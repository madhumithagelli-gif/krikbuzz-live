import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./context/AuthProvider";
import SmoothScroll from "./components/layout/SmoothScroll";
import "./styles/index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <SmoothScroll>
          <App />
        </SmoothScroll>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
