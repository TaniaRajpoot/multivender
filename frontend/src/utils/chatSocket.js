import axios from "axios";
import socketIO from "socket.io-client";
import { server, socket_server } from "../server";

// Opens live chat for a logged-in customer or shop. The backend gives out a
// short-lived pass that proves who they are, and a new one on each reconnect.
export const openChatSocket = (accountId) =>
  socketIO(socket_server, {
    transports: ["websocket"],
    auth: async (send) => {
      try {
        const { data } = await axios.get(`${server}/conversation/chat-token/${accountId}`, {
          withCredentials: true,
        });
        send({ token: data.token });
      } catch {
        send({}); // the chat server refuses this; saved messages still work
      }
    },
  });
