import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { MiniHud } from "./components/MiniHud";

const params = new URLSearchParams(window.location.search);
const isHud = params.get("view") === "hud";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isHud ? <MiniHud /> : <App />}</StrictMode>
);
