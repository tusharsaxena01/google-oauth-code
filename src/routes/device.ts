//src/routes/device.ts
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";

const router = Router();

const modernPageTemplate = (title: string, content: string) => `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title} - QR Auth</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .card {
            background: white;
            padding: 40px;
            border-radius: 20px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            max-width: 450px;
            width: 100%;
            text-align: center;
        }
        .logo { font-size: 60px; margin-bottom: 20px; }
        h1 { color: #1a202c; font-size: 28px; margin-bottom: 10px; }
        p { color: #718096; margin-bottom: 20px; line-height: 1.6; }
        .code-display {
            background: #f7fafc;
            padding: 24px;
            border-radius: 12px;
            margin: 20px 0;
            font-size: 32px;
            font-weight: bold;
            letter-spacing: 4px;
            color: #667eea;
        }
        input {
            width: 100%;
            padding: 16px;
            border: 2px solid #e2e8f0;
            border-radius: 12px;
            font-size: 16px;
            margin-bottom: 16px;
            text-align: center;
            text-transform: uppercase;
            letter-spacing: 2px;
        }
        input:focus {
            outline: none;
            border-color: #667eea;
        }
        .btn {
            width: 100%;
            padding: 16px;
            border: none;
            border-radius: 12px;
            font-size: 16px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.3s ease;
            text-decoration: none;
            display: inline-block;
        }
        .btn-primary {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
        }
        .btn-primary:hover {
            transform: translateY(-2px);
            box-shadow: 0 8px 20px rgba(102, 126, 234, 0.4);
        }
        .btn-google {
            background: white;
            color: #1a202c;
            border: 2px solid #e2e8f0;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 12px;
        }
        .btn-google:hover {
            border-color: #667eea;
            transform: translateY(-2px);
        }
        .error {
            background: #fee2e2;
            color: #991b1b;
            padding: 16px;
            border-radius: 12px;
            margin-bottom: 20px;
        }
        .success {
            background: #d1fae5;
            color: #065f46;
            padding: 16px;
            border-radius: 12px;
            margin-bottom: 20px;
        }
        @media (max-width: 480px) {
            .card { padding: 30px 20px; }
            h1 { font-size: 24px; }
            .code-display { font-size: 24px; }
        }
    </style>
</head>
<body>
    <div class="card">
        ${content}
    </div>
</body>
</html>
`;

/**
 * Show device activation page
 */
router.get("/device", async (req, res) => {
  const userCode = (req.query.user_code as string)?.toUpperCase();

  if (!userCode) {
    // Show manual entry UI
    const content = `
      <div class="logo">📱</div>
      <h1>Activate Device</h1>
      <p>Enter the code shown on your device to continue</p>
      <form method="POST" action="/device">
        <input
          name="userCode"
          placeholder="ENTER CODE"
          required
          maxlength="6"
          pattern="[A-Za-z0-9]{6}"
          autocomplete="off"
        />
        <button type="submit" class="btn btn-primary">Continue</button>
      </form>
    `;
    return res.send(modernPageTemplate("Activate Device", content));
  }

  const record = await prisma.deviceAuthorization.findUnique({
    where: { userCode },
  });

  if (!record || record.expiresAt < new Date()) {
    const content = `
      <div class="logo">⏰</div>
      <h1>Code Expired</h1>
      <div class="error">
        The code you entered is invalid or has expired.
      </div>
      <a href="/device" class="btn btn-primary">Try Again</a>
    `;
    return res.send(modernPageTemplate("Code Expired", content));
  }

  const content = `
    <div class="logo">🔐</div>
    <h1>Sign In</h1>
    <p>Your activation code:</p>
    <div class="code-display">${userCode}</div>
    <p style="margin-bottom: 24px;">Click below to authenticate with Google</p>
    <a href="/auth/google?device_code=${record.deviceCode}" class="btn btn-google">
      <svg width="20" height="20" viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
      </svg>
      Continue with Google
    </a>
  `;
  res.send(modernPageTemplate("Sign In", content));
});

router.post("/device", async (req, res) => {
  const userCode = req.body.userCode?.toUpperCase();

  if (!userCode) {
    const content = `
      <div class="logo">❌</div>
      <h1>Error</h1>
      <div class="error">Missing user code</div>
      <a href="/device" class="btn btn-primary">Try Again</a>
    `;
    return res.status(400).send(modernPageTemplate("Error", content));
  }

  const record = await prisma.deviceAuthorization.findUnique({
    where: { userCode },
  });

  if (!record || record.expiresAt < new Date()) {
    const content = `
      <div class="logo">⏰</div>
      <h1>Code Expired</h1>
      <div class="error">Invalid or expired code</div>
      <a href="/device" class="btn btn-primary">Try Again</a>
    `;
    return res.status(400).send(modernPageTemplate("Code Expired", content));
  }

  if (record.status !== "PENDING") {
    const content = `
      <div class="logo">⚠️</div>
      <h1>Code Already Used</h1>
      <div class="error">This code has already been used</div>
      <a href="/device" class="btn btn-primary">Get New Code</a>
    `;
    return res.status(400).send(modernPageTemplate("Code Already Used", content));
  }

  res.redirect(`/auth/google?device_code=${record.deviceCode}`);
});



export default router;