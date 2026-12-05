import { io } from "socket.io-client";
import { getApiBaseUrl } from "./api";

export function createQueueSocket(token) {
  return io(getApiBaseUrl(), {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnectionAttempts: 8,
    reconnectionDelay: 1000
  });
}
