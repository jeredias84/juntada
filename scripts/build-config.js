// Genera public/config.js con las variables de entorno de Vercel (SUPABASE_URL y SUPABASE_ANON_KEY;
// también acepta los nombres NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY que muestra Supabase).
// La clave "anon"/"publishable" de Supabase es pública por diseño: está bien que llegue al navegador.
const fs = require("fs");
const path = require("path");
const cfg = {
  supabaseUrl: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim(),
};
if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) console.warn("Aviso: faltan SUPABASE_URL o SUPABASE_ANON_KEY; la sincronización no va a funcionar en Vercel.");
fs.writeFileSync(path.join(__dirname, "..", "public", "config.js"), "window.JUNTADA_CONFIG = " + JSON.stringify(cfg) + ";\n");
console.log("config.js generado");
