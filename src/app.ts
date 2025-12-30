// src/app.ts
import express from "express";
import session from "express-session";
import passport from "./lib/passport.js";
import authRouter from "./routes/auth.js";
import oAuthRouter from './routes/oauth.js';
import deviceRouter from './routes/device.js';
import sessionRouter from './routes/session.js';

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
    session({
        secret: process.env.SESSION_SECRET || "keyboard-cat",
        resave: false,
        saveUninitialized: false,
        cookie: {
            secure: false, // true if using HTTPS
            httpOnly: true,
            maxAge: 1000 * 60 * 5, // 5 minutes
        },
    })
);

app.use(express.static("public"));
app.use(deviceRouter);
app.use('/oauth', oAuthRouter);
app.use('/sessions', sessionRouter);

app.use("/auth", authRouter);
app.use(passport.initialize());
app.use(passport.session());


export default app;
