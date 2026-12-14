// Entry point of the dashboard: maps each URL to a page.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "./index.css";
import { Layout } from "./components/Layout";
import { Overview } from "./pages/Overview";
import { MonitorDetail } from "./pages/MonitorDetail";
import { ServerDetail } from "./pages/ServerDetail";
import { Incidents } from "./pages/Incidents";
import { Investigations } from "./pages/Investigations";
import { InvestigationDetail } from "./pages/InvestigationDetail";

const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <Overview /> },
      { path: "monitors/:id", element: <MonitorDetail /> },
      { path: "servers/:id", element: <ServerDetail /> },
      { path: "incidents", element: <Incidents /> },
      { path: "investigations", element: <Investigations /> },
      { path: "investigations/:id", element: <InvestigationDetail /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
