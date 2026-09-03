export type ResumeRoute = "onboarding" | "baseline" | "today";
export interface SessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
type SavedSession = { refreshToken: string; route: ResumeRoute };
type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
};

export class AuthSession {
  private saved: SavedSession | null = null;
  private accessToken = "";
  private expiresAt = 0;
  private refreshing: Promise<string> | undefined;
  async signOut() {
    await this.refreshing?.catch(() => undefined);
    await this.clear();
  }
  private readonly key: string;
  constructor(
    private readonly config: { url: string; anonKey: string },
    private readonly storage: SessionStorage,
  ) {
    this.key = `vmate.session.${config.url.replace(/[^a-zA-Z0-9]/g, "_")}`;
  }
  async accept(body: TokenResponse, route: ResumeRoute = "onboarding") {
    if (!body.access_token || !body.refresh_token || !body.expires_in)
      throw new Error("auth_failed");
    this.saved = { refreshToken: body.refresh_token, route };
    // Persist rotating refresh tokens before allowing another authenticated request.
    await this.storage.setItem(this.key, JSON.stringify(this.saved));
    this.accessToken = body.access_token;
    this.expiresAt = Date.now() + body.expires_in * 1000;
  }
  async checkpoint(route: ResumeRoute) {
    if (!this.saved) return;
    await this.storage.setItem(
      this.key,
      JSON.stringify({ ...this.saved, route }),
    );
    this.saved.route = route;
  }
  async restore(): Promise<ResumeRoute | null> {
    const raw = await this.storage.getItem(this.key);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as SavedSession;
      if (
        !value.refreshToken ||
        !["onboarding", "baseline", "today"].includes(value.route)
      )
        throw new Error();
      this.saved = value;
    } catch {
      await this.clear();
      return null;
    }
    try {
      await this.token();
    } catch (error) {
      if (!this.saved) return null;
      throw error;
    }
    return this.saved?.route ?? null;
  }
  async clear() {
    this.saved = null;
    this.accessToken = "";
    this.expiresAt = 0;
    await this.storage.removeItem(this.key);
  }
  async token(): Promise<string> {
    if (this.accessToken && Date.now() < this.expiresAt)
      return this.accessToken;
    if (!this.saved) throw new Error("session_expired");
    if (!this.refreshing)
      this.refreshing = this.refresh().finally(() => {
        this.refreshing = undefined;
      });
    return this.refreshing;
  }
  private async refresh() {
    const response = await fetch(
      `${this.config.url}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers: {
          apikey: this.config.anonKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ refresh_token: this.saved!.refreshToken }),
      },
    );
    const body = (await response.json()) as TokenResponse & {
      error_code?: string;
      code?: string;
    };
    if (!response.ok) {
      if (
        [
          "refresh_token_not_found",
          "refresh_token_already_used",
          "session_not_found",
          "session_expired",
          "user_not_found",
          "user_banned",
        ].includes(body.error_code ?? body.code ?? "")
      ) {
        await this.clear();
        throw new Error("session_expired");
      }
      throw new Error("session_refresh_unavailable");
    }
    await this.accept(body, this.saved!.route);
    return this.accessToken;
  }
}
