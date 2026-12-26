import { Loading } from "./QueryState";
import { createRoot } from "react-dom/client";
import {
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type ReactNode,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  Anchor,
  Truck,
  Moon,
  Sun,
  Box,
  ShieldCheck,
  PanelLeft,
  Factory,
  LogOut,
  ArrowRight,
  Building2,
  Workflow,
  ShoppingCart,
  ClipboardList,
  Boxes,
  FolderTree,
  Compass,
  FlaskConical,
  BarChart3,
  Wallet,
  Cuboid,
} from "lucide-react";
import { auth, api, signIn } from "./session";
import { Inventory } from "./Inventory";
import { Jobs, type Membership } from "./Jobs";
import "@fontsource-variable/inter/index.css";
import "./theme.css";

const Port = lazy(() => import("./Port"));
const PlanningStudio = lazy(() => import("./PlanningStudio"));
const SimulationTheater = lazy(() => import("./SimulationTheater"));
const ControlTower = lazy(() => import("./ControlTower"));
const TwinWorkbench = lazy(() => import("./features/twin/ui/TwinWorkbench"));
const Finance = lazy(() => import("./Finance"));
const Fleet = lazy(() => import("./Fleet"));
const Materials = lazy(() => import("./Materials"));
const Permissions = lazy(() => import("./Permissions"));
const Purchases = lazy(() => import("./Purchases"));
const Orders = lazy(() => import("./Orders"));
const Catalog = lazy(() => import("./Catalog"));
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10000 } },
});
if (localStorage.getItem("atlas.theme") === "light")
  document.documentElement.classList.add("light");
function Theme() {
  const [light, setLight] = useState(
    document.documentElement.classList.contains("light"),
  );
  return (
    <button
      className="theme-toggle"
      aria-label="Alternar tema"
      title={light ? "Tema escuro" : "Tema claro"}
      onClick={() => {
        const next = document.documentElement.classList.toggle("light");
        setLight(next);
        localStorage.setItem("atlas.theme", next ? "light" : "dark");
      }}
    >
      {light ? <Moon /> : <Sun />}
    </button>
  );
}
const root = createRoot(document.getElementById("root")!);
function Logo() {
  return (
    <div className="logo">
      <svg aria-hidden="true" viewBox="0 0 40 40" fill="currentColor">
        <path d="M1 35 18 4h6L7 35zM12 35l9-16 4 7-5 9zM23 15l4-7 13 27h-8z" />
      </svg>
      Atlas <small>Enterprise</small>
    </div>
  );
}
function Landing({ error = false }: { error?: boolean }) {
  return (
    <main className="landing">
      <div className="mast">
        <Logo />
        <Theme />
      </div>
      <div className="intro">
        <p className="eyebrow">Supply chain operating system</p>
        <h1>
          Central de
          <br />
          operações<span>.</span>
        </h1>
        <p>
          Acesse sua organização com a conta corporativa para gerenciar a cadeia
          de suprimentos.
        </p>
        {error && (
          <p role="alert">
            Não foi possível validar sua sessão. Tente novamente.
          </p>
        )}
        <button
          className="primary"
          onClick={() =>
            auth.signinRedirect().catch(() => root.render(<Landing error />))
          }
        >
          Entrar <ArrowRight />
        </button>
      </div>
      <figure>
        <img
          src="/terminal.webp"
          width="1600"
          height="1450"
          alt="Ilustração isométrica de um terminal com navio, pórticos e centro de distribuição"
        />
      </figure>
      <div className="signature">
        <small>
          <ShieldCheck />
          Ambiente local · Dados fictícios
        </small>
        <small>
          <Box /> Terminal intermodal
        </small>
      </div>
    </main>
  );
}
function Workspace({ children }: { children: ReactNode }) {
  const [queries] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 10000, gcTime: 0 } },
      }),
  );
  return <QueryClientProvider client={queries}>{children}</QueryClientProvider>;
}
const DriverPortal = lazy(() => import("./DriverPortal"));
function Shell() {
  const [tenant, setTenant] = useState("");
  const [section, setSection] = useState("jobs");
  const modules = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = modules.current;
    if (!list) return;
    function reveal() {
      const active = list?.querySelector<HTMLButtonElement>(
        'button[aria-pressed="true"]',
      );
      if (!list || !active) return;
      const bounds = list.getBoundingClientRect(),
        box = active.getBoundingClientRect();
      if (box.left < bounds.left || box.right > bounds.right)
        list.scrollLeft +=
          box.left - bounds.left - (bounds.width - box.width) / 2;
      if (box.top < bounds.top || box.bottom > bounds.bottom)
        list.scrollTop +=
          box.top - bounds.top - (bounds.height - box.height) / 2;
    }
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    reveal();
    return () => observer.disconnect();
  }, [section, tenant]);
  const [compact, collapse] = useState(false);
  function navigate(next: string) {
    setSection(next);
    window.scrollTo(0, 0);
    document.getElementById("workspace")?.focus({ preventScroll: true });
  }
  const members = useQuery({
    queryKey: ["memberships"],
    queryFn: () => api<Membership[]>("memberships"),
    refetchInterval: 10000,
  });
  if (!tenant && members.data?.[0]) setTenant(members.data[0].tenantId);
  const member = members.data?.find((m) => m.tenantId === tenant);
  const operator = member?.role === "PORT_OPERATOR";
  const canPort =
    !!member &&
    ["ADMIN", "PORT_OPERATOR", "PLANNER", "AUDITOR"].includes(member.role);
  const driver = member?.role === "DRIVER";
  const portal = member?.role === "CUSTOMER";
  const canBuild =
    !!member &&
    ["ADMIN", "PLANNER", "AUDITOR", "SUPERVISOR"].includes(member.role);
  const canTransport =
    !!member &&
    ["ADMIN", "TRANSPORT", "PLANNER", "AUDITOR"].includes(member.role);
  const canBuy =
    !!member && ["ADMIN", "BUYER", "AUDITOR"].includes(member.role);
  const canPlan =
    !!member && ["ADMIN", "PLANNER", "AUDITOR"].includes(member.role);
  const canFinance =
    !!member && ["ADMIN", "PLANNER", "BUYER", "AUDITOR"].includes(member.role);
  const canTower = !!member && !driver && !portal;
  const scope = member?.tenantId + "-" + member?.version;
  return (
    <>
      <a href="#workspace" className="skip">
        Ir para o conteúdo
      </a>
      <nav className={compact ? "rail compact" : "rail"} aria-label="Principal">
        <div className="mast">
          <Logo />
          <button
            className="collapse-nav"
            aria-label={compact ? "Expandir menu" : "Recolher menu"}
            onClick={() => collapse(!compact)}
          >
            <PanelLeft />
          </button>
        </div>
        <div ref={modules} className="modules">
          {canTower && (
            <button
              title="Torre"
              aria-label="Torre"
              aria-pressed={section === "tower"}
              onClick={() => navigate("tower")}
            >
              <BarChart3 />
              <span>Torre</span>
            </button>
          )}
          {canTower && (
            <button
              title="Gêmeo 3D"
              aria-label="Gêmeo 3D"
              aria-pressed={section === "twin"}
              onClick={() => navigate("twin")}
            >
              <Cuboid />
              <span>Gêmeo 3D</span>
            </button>
          )}
          {!portal && !driver && !operator && (
            <>
              <button
                title="Execuções"
                aria-label="Execuções"
                aria-pressed={section === "jobs"}
                onClick={() => navigate("jobs")}
              >
                <Workflow />
                <span>Execuções</span>
              </button>
              <button
                title="Cadastros"
                aria-label="Cadastros"
                aria-pressed={section === "catalog"}
                onClick={() => navigate("catalog")}
              >
                <FolderTree />
                <span>Cadastros</span>
              </button>
              <button
                title="Estoque"
                aria-label="Estoque"
                aria-pressed={section === "inventory"}
                onClick={() => navigate("inventory")}
              >
                <Boxes />
                <span>Estoque</span>
              </button>
            </>
          )}
          {operator ? null : driver ? (
            <button
              title="Viagens"
              aria-label="Viagens"
              aria-pressed={section !== "profile"}
              onClick={() => navigate("driver")}
            >
              <Truck />
              <span>Viagens</span>
            </button>
          ) : (
            <button
              title="Pedidos"
              aria-label="Pedidos"
              aria-pressed={
                section === "orders" || (portal && section !== "profile")
              }
              onClick={() => navigate("orders")}
            >
              <ClipboardList />
              <span>Pedidos</span>
            </button>
          )}
          {canBuild && (
            <button
              title="Produção"
              aria-label="Produção"
              aria-pressed={section === "manufacturing"}
              onClick={() => navigate("manufacturing")}
            >
              <Factory />
              <span>Produção</span>
            </button>
          )}
          {canTransport && (
            <button
              title="Transporte"
              aria-label="Transporte"
              aria-pressed={section === "transport"}
              onClick={() => navigate("transport")}
            >
              <Truck />
              <span>Transporte</span>
            </button>
          )}
          {canPort && (
            <button
              title="Porto"
              aria-label="Porto"
              aria-pressed={
                section === "port" || (operator && section !== "profile")
              }
              onClick={() => navigate("port")}
            >
              <Anchor />
              <span>Porto</span>
            </button>
          )}
          {canBuy && (
            <button
              title="Compras"
              aria-label="Compras"
              aria-pressed={section === "purchases"}
              onClick={() => navigate("purchases")}
            >
              <ShoppingCart />
              <span>Compras</span>
            </button>
          )}
          {canPlan && (
            <button
              title="Planejamento"
              aria-label="Planejamento"
              aria-pressed={section === "planning"}
              onClick={() => navigate("planning")}
            >
              <Compass />
              <span>Planejamento</span>
            </button>
          )}
          {canPlan && (
            <button
              title="Simulação"
              aria-label="Simulação"
              aria-pressed={section === "simulation"}
              onClick={() => navigate("simulation")}
            >
              <FlaskConical />
              <span>Simulação</span>
            </button>
          )}
          {canFinance && (
            <button
              title="Financeiro"
              aria-label="Financeiro"
              aria-pressed={section === "finance"}
              onClick={() => navigate("finance")}
            >
              <Wallet />
              <span>Financeiro</span>
            </button>
          )}
        </div>
        <div className="account">
          <button
            title={member?.name ?? "Organização"}
            aria-label={member?.name ?? "Organização"}
            aria-pressed={section === "profile"}
            onClick={() => navigate("profile")}
          >
            <Building2 />
            <span>{member?.name ?? "Organização"}</span>
          </button>
          <Theme />
          <button
            title="Sair"
            aria-label="Sair"
            onClick={() => {
              sessionStorage.removeItem("atlas.session");
              client.clear();
              void auth.signoutRedirect();
            }}
          >
            <LogOut />
            <span>Sair</span>
          </button>
        </div>
      </nav>
      <main id="workspace" tabIndex={-1}>
        <Workspace key={scope}>
          {members.isPending ? (
            <Loading>Verificando acesso…</Loading>
          ) : members.isError ? (
            <>
              <p role="alert">{members.error.message}</p>
              <button onClick={() => void members.refetch()}>
                Tentar novamente
              </button>
            </>
          ) : !member ? (
            <section>
              <p role="alert">Sem vínculo autorizado na empresa selecionada.</p>
              {members.data.map((m) => (
                <button
                  key={m.tenantId}
                  onClick={() => {
                    navigate("profile");
                    setTenant(m.tenantId);
                  }}
                >
                  Acessar {m.name}
                </button>
              ))}
            </section>
          ) : canPort &&
            (section === "port" || (operator && section !== "profile")) ? (
            <Suspense fallback={<Loading>Carregando terminal…</Loading>}>
              <Port key={scope} member={member} />
            </Suspense>
          ) : driver && section !== "profile" ? (
            <Suspense fallback={<Loading>Carregando viagens…</Loading>}>
              <DriverPortal tenant={member.tenantId} />
            </Suspense>
          ) : section === "orders" || (portal && section !== "profile") ? (
            <Suspense fallback={<Loading>Carregando pedidos…</Loading>}>
              <Orders member={member} />
            </Suspense>
          ) : section === "transport" && canTransport ? (
            <Suspense fallback={<Loading>Carregando frota…</Loading>}>
              <Fleet key={scope} member={member} />
            </Suspense>
          ) : section === "manufacturing" && canBuild ? (
            <Suspense fallback={<Loading>Carregando produção…</Loading>}>
              <Materials key={scope} member={member} />
            </Suspense>
          ) : section === "purchases" && canBuy ? (
            <Suspense fallback={<Loading>Carregando compras…</Loading>}>
              <Purchases member={member} />
            </Suspense>
          ) : section === "planning" && canPlan ? (
            <Suspense fallback={<Loading>Carregando planejamento…</Loading>}>
              <PlanningStudio key={scope} member={member} />
            </Suspense>
          ) : section === "simulation" && canPlan ? (
            <Suspense
              fallback={<Loading>Carregando laboratório de simulação…</Loading>}
            >
              <SimulationTheater key={scope} member={member} />
            </Suspense>
          ) : section === "finance" && canFinance ? (
            <Suspense fallback={<Loading>Carregando financeiro…</Loading>}>
              <Finance key={scope} member={member} />
            </Suspense>
          ) : section === "tower" && canTower ? (
            <Suspense
              fallback={<Loading>Carregando torre de controle…</Loading>}
            >
              <ControlTower key={scope} member={member} />
            </Suspense>
          ) : section === "twin" && canTower ? (
            <Suspense fallback={<Loading>Carregando motor 3D…</Loading>}>
              <TwinWorkbench key={scope} member={member} />
            </Suspense>
          ) : section === "catalog" ? (
            <Suspense fallback={<Loading>Carregando cadastros…</Loading>}>
              <Catalog key={scope} member={member} />
            </Suspense>
          ) : section === "inventory" ? (
            <Inventory key={scope} member={member} />
          ) : section === "profile" ? (
            <>
              <section>
                <header>
                  <h1>Organização</h1>
                </header>
                <div className="detail">
                  <label>
                    Empresa ativa
                    <select
                      value={member.tenantId}
                      onChange={(e) => setTenant(e.target.value)}
                    >
                      {members.data.map((m) => (
                        <option key={m.tenantId} value={m.tenantId}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p>
                    {member.role === "ADMIN"
                      ? "Administrador"
                      : member.role === "WAREHOUSE"
                        ? "Operador de armazém"
                        : member.role === "PLANNER"
                          ? "Planejador"
                          : member.role === "SUPERVISOR"
                            ? "Supervisor de fábrica"
                            : member.role === "TRANSPORT"
                              ? "Gestor de transporte"
                              : member.role === "BUYER"
                                ? "Comprador"
                                : operator
                                  ? "Operador portuário"
                                  : driver
                                    ? "Motorista"
                                    : portal
                                      ? "Cliente"
                                      : "Auditor"}
                  </p>
                </div>
              </section>
              {member.role === "ADMIN" && (
                <Suspense fallback={<Loading>Carregando acessos…</Loading>}>
                  <Permissions key={scope} tenant={member.tenantId} />
                </Suspense>
              )}
            </>
          ) : (
            <Jobs key={scope} member={member} />
          )}
        </Workspace>
      </main>
    </>
  );
}
function expired() {
  sessionStorage.removeItem("atlas.session");
  client.clear();
  root.render(<Landing error />);
}
auth.events.addAccessTokenExpired(expired);
auth.events.addSilentRenewError(expired);
signIn()
  .then((user) => {
    if (!user) return root.render(<Landing />);
    sessionStorage.setItem("atlas.session", "1");
    root.render(
      <QueryClientProvider client={client}>
        <Shell />
      </QueryClientProvider>,
    );
  })
  .catch(expired);
