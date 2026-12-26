import {
  UserManager,
  WebStorageStateStore,
  InMemoryWebStorage,
} from "oidc-client-ts";

export const auth = new UserManager({
  authority: location.origin + "/auth/realms/atlas",
  client_id: "atlas-web",
  redirect_uri: location.origin + "/",
  post_logout_redirect_uri: location.origin + "/",
  response_type: "code",
  scope: "openid profile",
  userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
  stateStore: new WebStorageStateStore({ store: sessionStorage }),
  automaticSilentRenew: true,
  monitorSession: false,
});
export async function signIn() {
  const params = new URLSearchParams(location.search);
  if (params.has("code") || params.has("error")) {
    const callback = location.href;
    history.replaceState(null, "", "/");
    return auth.signinRedirectCallback(callback);
  }
  if (sessionStorage.getItem("atlas.session")) await auth.signinRedirect();
}

async function send(
  path: string,
  tenant?: string,
  body?: unknown,
  key?: string,
) {
  const user = await auth.getUser();
  if (!user || user.expired)
    throw new Error("Sessão expirada. Entre novamente.");
  const response = await fetch("/api/v1/" + path, {
    headers: {
      Authorization: "Bearer " + user.access_token,
      ...(tenant ? { "X-Tenant-ID": tenant } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok)
    throw new Error(
      (
        {
          403: "Acesso negado.",
          400: "Confira os campos e os dias de operação.",
          422: "Dados incompatíveis. Confira horários, unidades e restrições do cadastro.",
          409: "Conflito de cadastro ou saldo. Consulte a versão atual e tente novamente.",
          429: "Fila cheia. Tente novamente mais tarde.",
          401: "Sessão inválida. Entre novamente.",
        } as Record<number, string>
      )[response.status] ??
        "Não foi possível concluir a solicitação. Tente novamente.",
    );
  return response;
}

export async function api<T>(
  path: string,
  tenant?: string,
  body?: unknown,
  key?: string,
): Promise<T> {
  return (await send(path, tenant, body, key)).json();
}

export async function apiRequest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  tenant: string,
  body?: unknown,
  key?: string,
): Promise<{ status: number; data: T | null; errorText?: string }> {
  const user = await auth.getUser();
  if (!user || user.expired) {
    throw new Error("Sessão expirada. Entre novamente.");
  }
  const response = await fetch("/api/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + user.access_token,
      "X-Tenant-ID": tenant,
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as {
        detail?: string;
        message?: string;
      };
      detail = payload.detail ?? payload.message ?? detail;
    } catch {
      // keep status text
    }
    return { status: response.status, data: null, errorText: detail };
  }
  const data = (await response.json()) as T;
  return { status: response.status, data };
}
export async function download(path: string, tenant: string, filename: string) {
  const blob = await (await send(path, tenant)).blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
