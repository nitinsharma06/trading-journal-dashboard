import type { Actions } from "../../server/src/actions";

type ActionMap = typeof Actions;
export type ApiResponse<T, K extends keyof ActionMap> = Awaited<ReturnType<ActionMap[K]["handler"]>>;
type Api = { [K in keyof ActionMap]: (args: Parameters<ActionMap[K]["handler"]>[1]) => Promise<Awaited<ReturnType<ActionMap[K]["handler"]>>> };

export const api = new Proxy({}, {
  get: (_target, action: string) => async (args: unknown) => {
    const response = await fetch("/api/actions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "include", body: JSON.stringify({ action, args }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
    return payload.result;
  },
}) as Api;
