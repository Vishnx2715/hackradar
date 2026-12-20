import { createRoot } from "react-dom/client";
import Login from "./login/page";
import App from "./page";
import "./globals.css";

const login = location.pathname === "/login";
document.title = login
  ? "Sign in | HackRadar"
  : "HackRadar | Global Hackathons";
createRoot(document.getElementById("root")!).render(
  login ? <Login /> : <App />,
);

if (
  "serviceWorker" in navigator &&
  (location.protocol === "https:" ||
    ["localhost", "127.0.0.1"].includes(location.hostname))
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
