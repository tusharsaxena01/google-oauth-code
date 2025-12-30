# Session Management Setup

## Quick Start

### 1. Update your `.env` file

Add or update these configuration options in your `.env` file:

```bash
# Enable single-device mode (optional - set to true to enforce one device at a time)
SINGLE_DEVICE_MODE=false

# Token expiry settings
REFRESH_TOKEN_EXPIRY=7d
ACCESS_TOKEN_EXPIRY=15m
DEVICE_CODE_EXPIRY=600
QR_SESSION_EXPIRY=120

# Session secret (required)
SESSION_SECRET=your-random-secret-here
```

### 2. Start the server

```bash
npm run dev
```

### 3. Access the application

- **Landing Page**: http://localhost:3000/
- **Session Management**: http://localhost:3000/sessions.html
- **Device Activation**: http://localhost:3000/device
- **WebSocket Test**: http://localhost:3000/test-websocket.html

## Features

### ✅ Session Management Dashboard
- View all active sessions with device information
- See current device highlighted
- Revoke individual sessions
- Revoke all other sessions at once
- Logout from current session

### ✅ Single-Device Mode
- Set `SINGLE_DEVICE_MODE=true` in `.env` to enable
- When enabled, logging in from a new device automatically revokes all previous sessions
- When disabled (default), users can have multiple active sessions

### ✅ Auto-Refresh Tokens
- Access tokens expire in 15 minutes (configurable)
- Refresh tokens expire in 7 days (configurable)
- Automatic token rotation on refresh (old token is invalidated)

### ✅ Device Information
- Shows browser and OS information
- Displays IP address
- Tracks creation time and last activity

## Testing Single-Device Mode

1. Update `.env`:
   ```bash
   SINGLE_DEVICE_MODE=true
   ```

2. Restart the server:
   ```bash
   npm run dev
   ```

3. Login from first browser/device:
   - Go to http://localhost:3000/
   - Generate QR code
   - Scan and approve
   - You'll be redirected to sessions page

4. Login from second browser/device (use incognito or different browser):
   - Go to http://localhost:3000/
   - Generate QR code
   - Scan and approve

5. Go back to first browser:
   - Try to refresh the sessions page
   - You should be logged out (session expired)

## API Endpoints

### Session Management
- `GET /sessions` - List all active sessions
- `DELETE /sessions/:id` - Revoke specific session
- `DELETE /sessions/others/revoke` - Revoke all other sessions
- `DELETE /sessions/all/revoke` - Revoke all sessions
- `POST /auth/logout` - Logout current session

### Authentication
- `GET /auth/qr` - Generate QR code
- `GET /auth/qr/status/:id` - Check QR status
- `POST /auth/refresh` - Refresh access token
- `GET /auth/me` - Get current user info

### Device Authorization
- `POST /oauth/device/code` - Get device code
- `POST /oauth/token` - Poll for token

## Troubleshooting

### Multiple devices still allowed
- Make sure `SINGLE_DEVICE_MODE=true` is set in `.env`
- Restart the server after changing `.env`
- Clear browser cache and localStorage

### Session not showing device info
- Device information is captured on login
- Old sessions may not have device info
- Login again to see device information

### WebSocket not connecting
- Make sure the server is running
- Check that the access token is valid
- Open browser console to see connection errors
