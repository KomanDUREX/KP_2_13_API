import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";
describe("TaskFlow D1", () => {
 it("connects to D1", async () => {
   const r=await SELF.fetch("http://localhost/api/health");
   expect(r.status).toBe(200);
   expect(await r.json()).toEqual({status:"ok",database:"connected"});
 });
 it("rejects unapproved origins", async () => {
   const r=await SELF.fetch("http://localhost/api/tasks",{headers:{Origin:"https://example.test"}});
   expect(r.status).toBe(403);
 });
 it("returns 204 for local CORS", async () => {
   const r=await SELF.fetch("http://localhost/api/tasks",{method:"OPTIONS",headers:{Origin:"http://localhost:5173"}});
   expect(r.status).toBe(204);
   expect(r.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
 });
});