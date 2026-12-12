/* Gera o par de chaves dos avisos no celular (VAPID). Rodar UMA vez, no seu computador:
     node scripts/gerar-chaves-vapid.mjs
   Copie cada valor direto para o painel do Supabase (Edge Functions › Secrets). Não cole em chat, e-mail nem arquivo do projeto.
     VAPID_PUBLIC_KEY   = (a chave pública impressa)
     VAPID_PRIVATE_KEY  = (a chave privada impressa)
     VAPID_SUBJECT      = mailto:comercial@peregrinosintercambio.com
   Se a chave privada vazar, gere outro par e troque os dois (os celulares reativam sozinhos ao abrir o app). */
import { webcrypto as crypto } from "node:crypto";
const b64u = (u8) => Buffer.from(u8).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const pub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
const jwk = await crypto.subtle.exportKey("jwk", par.privateKey);
console.log("\nVAPID_PUBLIC_KEY=" + b64u(pub));
console.log("VAPID_PRIVATE_KEY=" + jwk.d);
console.log("VAPID_SUBJECT=mailto:comercial@peregrinosintercambio.com\n");
console.log("Cole cada valor no Supabase (Edge Functions › Secrets). Depois feche esta janela do terminal.\n");
