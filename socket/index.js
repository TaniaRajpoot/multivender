require("dotenv").config({
  path: "./.env",
});
const app = require("express")();
const http = require("http");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");

// Must be the same value as CHAT_SECRET in the backend
const { CHAT_SECRET } = process.env;
if (!CHAT_SECRET) {
  console.error("CHAT_SECRET is missing. Set it to the same value as in the backend.");
  process.exit(1);
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.get("/", (req, res) => {
  res.send("Chat server is running");
});

// Nobody gets in without a chat pass from the backend. The pass says who they
// are, so the browser can't claim to be someone else.
io.use((socket, next) => {
  try {
    const pass = jwt.verify(socket.handshake.auth.token, CHAT_SECRET, {
      algorithms: ["HS256"],
      audience: "chat",
    });
    if (!pass.accountId) throw new Error("no account");
    socket.data.accountId = String(pass.accountId);
    next();
  } catch {
    next(new Error("please login to continue"));
  }
});

// How many open tabs each person has
const online = new Map();
const sendOnline = () => {
  io.emit("getUsers", [...online.keys()].map((userId) => ({ userId })));
};

const isId = (value) => typeof value === "string" && value.length > 0;

io.on("connection", (socket) => {
  const me = socket.data.accountId;

  // Each person has a room of their own, so every tab gets their messages
  socket.join(me);
  online.set(me, (online.get(me) || 0) + 1);
  sendOnline();

  // Anything can be sent here, so check it before using it
  socket.on("sendMessage", (data) => {
    const { receiverId, text, images } = data || {};
    if (!isId(receiverId)) return;
    socket.to(receiverId).emit("getMessage", { senderId: me, text, images });
  });

  // Updates the preview in the other person's chat list
  socket.on("updateLastMessage", (data) => {
    const { receiverId, lastMessage } = data || {};
    if (!isId(receiverId)) return;
    socket.to(receiverId).emit("getLastMessage", { lastMessage, lastMessageId: me });
  });

  socket.on("disconnect", () => {
    const tabs = online.get(me) - 1;
    if (tabs > 0) online.set(me, tabs);
    else online.delete(me);
    sendOnline();
  });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`Chat server is running on port ${PORT}`);
});
