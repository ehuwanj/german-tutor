import * as SecureStore from "expo-secure-store";
import type { SessionStorage } from "./auth-session";
export const sessionStorage: SessionStorage = {
  getItem: SecureStore.getItemAsync,
  setItem: SecureStore.setItemAsync,
  removeItem: SecureStore.deleteItemAsync,
};
