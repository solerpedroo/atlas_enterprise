import { createRoot } from "react-dom/client";
import { useState, lazy, Suspense, type ReactNode } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  Anchor,
  Truck,
  Layers,
  Factory,
  LogOut,
  ArrowRight,
  Building2,
  SunMoon,
  Workflow,
  ShoppingCart,
  ClipboardList,
  Boxes,
  FolderTree,
  Compass,
  FlaskConical,
  BarChart3,
  Wallet,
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
const root = createRoot(document.getElementById("root")!);
function Logo() {
  return (
    <div className="logo">
      <Layers /> ATLAS <small>Enterprise</small>
    </div>
  );
}
function Landing({ error = false }: { error?: boolean }) {
  return (
    <main className="landing">
      <Logo />
      <div>
        <p className="eyebrow">Supply Chain Operating System</p>
        <h1>Central de operações</h1>
        <p>Entre com sua conta corporativa para acessar a organização.</p>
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
      <small>Ambiente local · Dados fictícios</small>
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
  const [section, navigate] = useState("jobs");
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
      <nav>
        <Logo />
        <div className="flex gap-2 flex-wrap">
          {!portal && !driver && !operator && (
            <>
              {" "}
              <button
                aria-pressed={section === "jobs"}
                onClick={() => navigate("jobs")}
              >
                <Workflow />
                Execuções
              </button>
              <button
                aria-pressed={section === "catalog"}
                onClick={() => navigate("catalog")}
              >
                <FolderTree />
                Cadastros
              </button>
              <button
                aria-pressed={section === "inventory"}
                onClick={() => navigate("inventory")}
              >
                <Boxes />
                Estoque
              </button>
            </>
          )}
          {operator ? null : driver ? (
            <button
              aria-pressed={section !== "profile"}
              onClick={() => navigate("driver")}
            >
              <Truck />
              Viagens
            </button>
          ) : (
            <button
              aria-pressed={
                section === "orders" || (portal && section !== "profile")
              }
              onClick={() => navigate("orders")}
            >
              <ClipboardList />
              Pedidos
            </button>
          )}
          {canBuild && (
            <button
              aria-pressed={section === "manufacturing"}
              onClick={() => navigate("manufacturing")}
            >
              <Factory />
              Produção
            </button>
          )}
          {canTransport && (
            <button
              aria-pressed={section === "transport"}
              onClick={() => navigate("transport")}
            >
              <Truck />
              Transporte
            </button>
          )}
          {canPort && (
            <button
              aria-pressed={
                section === "port" || (operator && section !== "profile")
              }
              onClick={() => navigate("port")}
            >
              <Anchor />
              Porto
            </button>
          )}
          {canBuy && (
            <button
              aria-pressed={section === "purchases"}
              onClick={() => navigate("purchases")}
            >
              <ShoppingCart />
              Compras
            </button>
          )}
          {canPlan && (
            <button
              aria-pressed={section === "planning"}
              onClick={() => navigate("planning")}
            >
              <Compass />
              Planejamento
            </button>
          )}
          {canPlan && (
            <button
              aria-pressed={section === "simulation"}
              onClick={() => navigate("simulation")}
            >
              <FlaskConical />
              Simulação
            </button>
          )}
          {canFinance && (
            <button
              aria-pressed={section === "finance"}
              onClick={() => navigate("finance")}
            >
              <Wallet />
              Financeiro
            </button>
          )}
          {canTower && (
            <button
              aria-pressed={section === "tower"}
              onClick={() => navigate("tower")}
            >
              <BarChart3 />
              Torre
            </button>
          )}
          <button
            aria-pressed={section === "profile"}
            onClick={() => navigate("profile")}
          >
            <Building2 />
            {member?.name ?? "Organização"}
          </button>
          <button
            aria-label="Alternar tema"
            onClick={() => document.documentElement.classList.toggle("light")}
          >
            <SunMoon />
          </button>
          <button
            onClick={() => {
              sessionStorage.removeItem("atlas.session");
              client.clear();
              void auth.signoutRedirect();
            }}
          >
            <LogOut />
            Sair
          </button>
        </div>
      </nav>
      <main>
        <Workspace key={scope}>
          {members.isPending ? (
            <p>Verificando acesso…</p>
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
            <Suspense fallback={<p>Carregando terminal…</p>}>
              <Port key={scope} member={member} />
            </Suspense>
          ) : driver && section !== "profile" ? (
            <Suspense fallback={<p>Carregando viagens…</p>}>
              <DriverPortal tenant={member.tenantId} />
            </Suspense>
          ) : section === "orders" || (portal && section !== "profile") ? (
            <Suspense fallback={<p>Carregando pedidos…</p>}>
              <Orders member={member} />
            </Suspense>
          ) : section === "transport" && canTransport ? (
            <Suspense fallback={<p>Carregando frota…</p>}>
              <Fleet key={scope} member={member} />
            </Suspense>
          ) : section === "manufacturing" && canBuild ? (
            <Suspense fallback={<p>Carregando produção…</p>}>
              <Materials key={scope} member={member} />
            </Suspense>
          ) : section === "purchases" && canBuy ? (
            <Suspense fallback={<p>Carregando compras…</p>}>
              <Purchases member={member} />
            </Suspense>
          ) : section === "planning" && canPlan ? (
            <Suspense fallback={<p>Carregando planejamento…</p>}>
              <PlanningStudio key={scope} member={member} />
            </Suspense>
          ) : section === "simulation" && canPlan ? (
            <Suspense fallback={<p>Carregando laboratório de simulação…</p>}>
              <SimulationTheater key={scope} member={member} />
            </Suspense>
          ) : section === "finance" && canFinance ? (
            <Suspense fallback={<p>Carregando financeiro…</p>}>
              <Finance key={scope} member={member} />
            </Suspense>
          ) : section === "tower" && canTower ? (
            <Suspense fallback={<p>Carregando torre de controle…</p>}>
              <ControlTower key={scope} member={member} />
            </Suspense>
          ) : section === "catalog" ? (
            <Suspense fallback={<p>Carregando cadastros…</p>}>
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
                <Suspense fallback={<p>Carregando acessos…</p>}>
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
