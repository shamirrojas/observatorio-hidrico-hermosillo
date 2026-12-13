// Copia Leaflet y Chart.js desde node_modules a public/vendor (se ejecuta antes de cada despliegue).
import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public/vendor/leaflet/images", { recursive: true });
for (const f of ["leaflet.js", "leaflet.css"]) cpSync(`node_modules/leaflet/dist/${f}`, `public/vendor/leaflet/${f}`);
cpSync("node_modules/leaflet/dist/images", "public/vendor/leaflet/images", { recursive: true });
cpSync("node_modules/chart.js/dist/chart.umd.js", "public/vendor/chart.umd.js");
console.log("vendor listo");
