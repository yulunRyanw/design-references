import http from "node:http";
import https from "node:https";
import { Refusal } from "./common.mjs";

/* Many offices, and the sandboxes some agents run in, only let programs out through a proxy. Node doesn't use it by itself. */

/** The proxy this address has to go through, from the same settings curl reads. */
export function proxyFor({ protocol, hostname, port }, env = process.env) {
  const setting = name => env[name.toLowerCase()] || env[name];
  const address = protocol === "https:" ? setting("HTTPS_PROXY") : setting("HTTP_PROXY");
  if (!address) return null;
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (/^(localhost|127\.[\d.]+|::1)$/.test(host)) return null;
  const isLeftOut = (setting("NO_PROXY") ?? "").split(",").map(entry => entry.trim().toLowerCase()).filter(Boolean).some(entry => {
    if (entry === "*") return true;
    const [, name, only] = entry.match(/^\*?\.?(.*?)(?::(\d+))?$/);
    return (host === name || host.endsWith(`.${name}`)) && (!only || only === (port || (protocol === "https:" ? "443" : "80")));
  });
  const full = address.includes("://") ? address : `http://${address}`;
  if (isLeftOut || !URL.canParse(full)) return null;
  const proxy = new URL(full);
  // Any other kind, such as SOCKS, would need a package. Those are left alone and the picture is asked for directly.
  return proxy.protocol === "http:" || proxy.protocol === "https:" ? proxy : null;
}

const sender = proxy => (proxy.protocol === "https:" ? https : http);
const standard = proxy => ({ host: proxy.hostname.replace(/^\[|\]$/g, ""), port: proxy.port || (proxy.protocol === "https:" ? 443 : 80) });
function login({ username, password }) {
  if (!username) return {};
  return { "proxy-authorization": `Basic ${Buffer.from(`${decodeURIComponent(username)}:${decodeURIComponent(password)}`).toString("base64")}` };
}

/** What to send for a plain http address: the proxy gets the whole address and asks for it. */
export const throughProxy = (proxy, url, headers) => ({ ...standard(proxy), path: url.href, headers: { ...headers, ...login(proxy), host: url.host } });

/** For https, the proxy only passes bytes on. */
export function openTunnel(proxy, url, signal) {
  const target = `${url.hostname}:${url.port || 443}`;
  return new Promise((done, fail) => {
    sender(proxy).request({ ...standard(proxy), method: "CONNECT", path: target, headers: { host: target, ...login(proxy) }, signal, agent: false })
      .on("connect", ({ statusCode }, socket) => {
        if (statusCode === 200) return done(socket);
        socket.destroy();
        fail(new Refusal(`Your proxy didn't let ${url.hostname} through (${statusCode}). If your sandbox only allows some sites, ask the person to allow it, or drop this picture.`));
      })
      .on("response", response => {
        response.destroy();
        fail(new Refusal(`Your proxy didn't let ${url.hostname} through (${response.statusCode}). If your sandbox only allows some sites, ask the person to allow it, or drop this picture.`));
      })
      .on("error", fail)
      .end();
  });
}
