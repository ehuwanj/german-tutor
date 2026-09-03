import type { SessionStorage } from "./auth-session";
export const sessionStorage: SessionStorage = {
  async getItem(key) {
    return typeof localStorage === "undefined"
      ? null
      : localStorage.getItem(key);
  },
  async setItem(key, value) {
    localStorage.setItem(key, value);
  },
  async removeItem(key) {
    localStorage.removeItem(key);
  },
};
