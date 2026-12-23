import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import express from "express";

const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));
const PORT = process.env.PORT || 3000;

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });
  app.use(express.static(PUBLIC_DIR, {
    dotfiles: "deny",
    fallthrough: true,
    index: "index.html",
    maxAge: "1h"
  }));
  app.use((_req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });
  return app;
}

const isMainModule = process.argv[1]
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  const app = createApp();
  app.listen(PORT, "0.0.0.0", () => {
    process.stdout.write(`Pixel Play listening on 0.0.0.0:${PORT}\n`);
  });
}
