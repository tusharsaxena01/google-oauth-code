// src/lib/websocket.ts
import { Server as HTTPServer } from "http";
import { Server as SocketIOServer, Socket } from "socket.io";
import { verifyAccessToken } from "../utils/jwt.js";

let io: SocketIOServer | null = null;

/**
 * Initialize WebSocket server
 */
export function initializeWebSocket(httpServer: HTTPServer): SocketIOServer {
    io = new SocketIOServer(httpServer, {
        cors: {
            origin: process.env.BASE_URL || "http://localhost:3000",
            credentials: true,
        },
    });

    // Authentication middleware
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth.token;
            if (!token) {
                return next(new Error("Authentication token required"));
            }

            const payload = verifyAccessToken(token);
            socket.data.userId = payload.userId;
            socket.data.sessionId = payload.sessionId;
            next();
        } catch (error) {
            next(new Error("Invalid authentication token"));
        }
    });

    io.on("connection", (socket: Socket) => {
        const userId = socket.data.userId;
        console.log(`✅ WebSocket client connected: ${socket.id} (user: ${userId})`);

        // Join user-specific room
        socket.join(`user:${userId}`);

        socket.on("disconnect", () => {
            console.log(`❌ WebSocket client disconnected: ${socket.id}`);
        });
    });

    console.log("🔌 WebSocket server initialized");
    return io;
}

/**
 * Get the WebSocket server instance
 */
export function getWebSocketServer(): SocketIOServer {
    if (!io) {
        throw new Error("WebSocket server not initialized");
    }
    return io;
}

/**
 * Emit event to a specific user
 */
export function emitToUser(userId: string, event: string, data: any) {
    if (!io) {
        console.warn("WebSocket server not initialized, skipping event emission");
        return;
    }
    io.to(`user:${userId}`).emit(event, data);
}

/**
 * Session event types
 */
export const SessionEvents = {
    SESSION_CREATED: "session:created",
    SESSION_REVOKED: "session:revoked",
    SESSION_ACTIVITY: "session:activity",
    DEVICE_EXPIRED: "device:expired",
    TOKEN_REFRESHED: "token:refreshed",
} as const;
