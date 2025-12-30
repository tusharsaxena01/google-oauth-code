// src/utils/deviceFingerprint.ts
import crypto from "crypto";
import { Request } from "express";
import { UAParser } from "ua-parser-js";

/**
 * Generate a device fingerprint from request headers
 * Combines user-agent and IP address for unique device identification
 */
export function generateDeviceFingerprint(req: Request): string {
    const userAgent = req.headers["user-agent"] || "unknown";
    const ip = req.ip || req.headers["x-forwarded-for"] || "unknown";

    const fingerprint = `${userAgent}:${ip}`;
    return crypto.createHash("sha256").update(fingerprint).digest("hex");
}

/**
 * Extract a human-readable device name from user-agent
 */
export function getDeviceName(req: Request): string {
    const userAgent = req.headers["user-agent"];
    if (!userAgent) return "Unknown Device";

    const parser = new UAParser(userAgent);
    const result = parser.getResult();

    const browser = result.browser.name || "Unknown Browser";
    const browserVersion = result.browser.version?.split(".")[0] || "";
    const os = result.os.name || "Unknown OS";
    const osVersion = result.os.version || "";
    const device = result.device.type || "Desktop";

    // Format: "Chrome 120 on Windows 10" or "Safari on iPhone"
    if (device === "mobile" || device === "tablet") {
        return `${browser} on ${result.device.vendor || ""} ${result.device.model || device}`.trim();
    }

    return `${browser} ${browserVersion} on ${os} ${osVersion}`.trim();
}

/**
 * Get IP address from request
 */
export function getIpAddress(req: Request): string {
    const forwarded = req.headers["x-forwarded-for"];
    if (typeof forwarded === "string") {
        return forwarded.split(",")[0].trim();
    }
    return req.ip || "unknown";
}
