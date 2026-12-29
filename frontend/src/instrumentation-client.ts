import { reportFrontendFailure } from "./views/reportFailure";

window.addEventListener("error", () => reportFrontendFailure("runtime"));
window.addEventListener("unhandledrejection", () => reportFrontendFailure("unhandled_rejection"));
