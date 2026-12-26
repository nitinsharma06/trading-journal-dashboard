import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PrivateGate } from "./PrivateGate";
import "./theme.css";

try { document.documentElement.dataset.theme = window.localStorage.getItem("trading-journal-theme") === "dark" ? "dark" : "light"; } catch { document.documentElement.dataset.theme = "light"; }
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
const queryClient = new QueryClient();
createRoot(root).render(<StrictMode><QueryClientProvider client={queryClient}><PrivateGate><App /></PrivateGate></QueryClientProvider></StrictMode>);
