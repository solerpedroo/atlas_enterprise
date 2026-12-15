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

export async function api<T>(
  path: string,
  tenant?: string,
  body?: unknown,
  key?: string,
): Promise<T> {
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
          409: "Conflito com um registro existente.",
          429: "Fila cheia. Tente novamente mais tarde.",
          401: "Sessão inválida. Entre novamente.",
        } as Record<number, string>
      )[response.status] ??
        "Não foi possível concluir a solicitação. Tente novamente.",
    );
  return response.json();
}
