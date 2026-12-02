import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FORMAT = "splurifai-extension/v1";
const NOT_AN_EXTENSION = "no es un archivo de extensión de Splurifai";

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NOT_AN_EXTENSION);
  }
}

function signerKey(hex) {
  try {
    return createPublicKey({
      key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(hex, "hex").toString("base64url") },
      format: "jwk",
    });
  } catch {
    throw new Error(NOT_AN_EXTENSION);
  }
}

export function readExtensionFile(text) {
  const file = parsed(text);
  const fields = [file?.publicKey, file?.signature, file?.package];
  if (file?.format !== FORMAT || fields.some((field) => typeof field !== "string")) {
    throw new Error(NOT_AN_EXTENSION);
  }
  const signed = verify(
    null,
    Buffer.from(file.package, "utf8"),
    signerKey(file.publicKey),
    Buffer.from(file.signature, "base64"),
  );
  if (!signed) {
    throw new Error("la firma no corresponde al contenido: el archivo cambió después de firmarse");
  }
  const { manifest, code } = parsed(file.package);
  return { publicKey: file.publicKey, manifest, code };
}

export function differences(extension, folder) {
  const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
  const code = readFileSync(join(folder, "index.js"), "utf8");
  return [
    ...(JSON.stringify(manifest) === JSON.stringify(extension.manifest)
      ? []
      : [`${join(folder, "manifest.json")} no es el manifiesto del archivo`]),
    ...(code === extension.code ? [] : [`${join(folder, "index.js")} no es el código del archivo`]),
  ];
}

function siteOf(site) {
  return site.subdomains === true ? `${site.host} y sus subdominios` : site.host;
}

function summary({ publicKey, manifest }) {
  const sites = (manifest.sites ?? []).map(siteOf);
  return [
    `${manifest.id} ${manifest.version} (${manifest.name})`,
    `Firmante: ${publicKey}`,
    `Código fuente: ${manifest.source ?? "no lo declara"}`,
    `Sitios: ${sites.length === 0 ? "ninguno" : sites.join(", ")}`,
    "La firma corresponde al contenido.",
  ].join("\n");
}

function main([path, folder]) {
  if (!path) {
    process.stderr.write("uso: node verify.mjs <archivo .splurifai> [<carpeta con su manifest.json e index.js>]\n");
    return 2;
  }
  try {
    const extension = readExtensionFile(readFileSync(path, "utf8"));
    process.stdout.write(`${summary(extension)}\n`);
    if (!folder) {
      return 0;
    }
    const problems = differences(extension, folder);
    if (problems.length > 0) {
      process.stderr.write(`${problems.join("\n")}\n`);
      return 1;
    }
    process.stdout.write(`El manifiesto y el código son iguales a los de ${folder}.\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${path}: ${error.message}\n`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
