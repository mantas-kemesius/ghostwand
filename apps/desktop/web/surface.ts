// What things are made of. Every surface is calculated from the place inside the object, so wood shows its rings where it was cut,
// nothing stretches, and no picture has to be loaded.
import * as T from "three";

const NOISE = `
varying vec3 vIn;
uniform vec3 sColor; uniform vec4 sSet;
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n3(p);p=p*2.03+vec3(7.1,3.7,5.3);a*=.5;}return s;}
vec2 cell(vec3 x){vec3 i=floor(x),f=fract(x);float a=9.,b=9.;for(int u=-1;u<=1;u++)for(int v=-1;v<=1;v++)for(int w=-1;w<=1;w++){vec3 g=vec3(u,v,w),q=i+g;vec3 r=g+vec3(h3(q),h3(q+31.7),h3(q+73.3))-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}return sqrt(vec2(a,b));}
`;
/** Each sets: h (height, 0 to 1), k (how much of the second color), g (added roughness). `p` is the place in units. */
const HOW: Record<string, { code: string; bump: number; color: (c: T.Color) => T.Color }> = {
  wood: { code: "vec3 q=p*vec3(1.,.22,1.);float r=length(q.xz+vec2(1.3,.6)+.22*vec2(fbm(q*1.6),fbm(q*1.6+9.)))*9.+fbm(q*2.)*1.5;float ring=fract(r);ring=smoothstep(0.,.75,ring)*(1.-smoothstep(.86,1.,ring));float fib=n3(p*vec3(70.,3.,70.));k=ring*.75+fib*.25;h=ring*.35+fib*.5;g=(fib-.5)*.2;", bump: 0.004, color: (c) => c.clone().multiplyScalar(0.52) },
  marble: { code: "float v=abs(sin((p.x+p.y*.6+p.z*.4)*2.2+fbm(p*2.2)*7.));k=pow(1.-v,6.)*.9+smoothstep(.45,.8,fbm(p*1.4+4.))*.22;h=0.;g=k*.08;", bump: 0, color: (c) => c.clone().lerp(new T.Color("#4a4d55"), 0.72) },
  stone: { code: "vec2 c=cell(p*5.);float f=fbm(p*9.);k=smoothstep(.25,.75,f)*.8;h=f*.8+smoothstep(0.,.12,c.y-c.x)*.2;g=f*.15;", bump: 0.02, color: (c) => c.clone().multiplyScalar(0.62) },
  concrete: { code: "float f=fbm(p*3.),hole=smoothstep(.13,.06,cell(p*11.).x)*step(.55,n3(p*6.));k=f*.55+hole*.7;h=fbm(p*22.)*.35-hole;g=(f-.5)*.2;", bump: 0.008, color: (c) => c.clone().multiplyScalar(0.7) },
  terrazzo: { code: "vec2 c=cell(p*7.);float chip=smoothstep(.1,.13,c.y-c.x)*step(.42,h3(floor(p*7.+c.x)));k=chip*(.35+.65*h3(floor(p*9.)));h=0.;g=chip*-.08;", bump: 0, color: (c) => c.clone().lerp(new T.Color("#7a4b3a"), 0.75) },
  brushed: { code: "float f=n3(p*vec3(2.,260.,260.))*.6+n3(p*vec3(1.,90.,90.))*.4;k=f*.25;h=f;g=(f-.5)*.35;", bump: 0.0012, color: (c) => c.clone().multiplyScalar(0.72) },
  leather: { code: "vec2 c=cell(p*16.+fbm(p*8.)*.8);float e=smoothstep(.02,.22,c.y-c.x);k=(1.-e)*.7+fbm(p*3.)*.25;h=e*(.75+.25*n3(p*60.));g=(1.-e)*.15;", bump: 0.008, color: (c) => c.clone().multiplyScalar(0.5) },
  fabric: { code: "vec3 q=p*42.;vec3 a=abs(nrm);vec2 w=a.z>.5?q.xy:a.y>.5?q.xz:q.zy;float s=step(1.,mod(floor(w.x)+floor(w.y),2.));vec2 f=fract(w)-.5;float t=s>.5?1.-abs(f.x)*1.7:1.-abs(f.y)*1.7;h=t;k=(1.-t)*.55+n3(p*90.)*.2;g=.1;", bump: 0.006, color: (c) => c.clone().multiplyScalar(0.6) },
  knit: { code: "vec3 q=p*vec3(15.,15.,15.);vec3 a=abs(nrm);vec2 w=a.z>.5?q.xy:a.y>.5?q.xz:q.zy;w.y+=abs(fract(w.x)-.5)*1.3;vec2 f=fract(w)-.5;float t=1.-smoothstep(.12,.5,length(f*vec2(.8,1.)));h=t*.9+n3(p*90.)*.1;k=(1.-t)*.8;g=.1;", bump: 0.02, color: (c) => c.clone().multiplyScalar(0.55) },
  skin: { code: "float f=fbm(p*5.);vec2 c=cell(p*48.);k=smoothstep(.4,.75,f)*.5;h=smoothstep(0.,.25,c.y-c.x)*.8;g=(f-.5)*.18;", bump: 0.0014, color: (c) => c.clone().lerp(new T.Color("#c4513f"), 0.38) },
  paper: { code: "float f=fbm(p*vec3(26.,30.,28.));k=smoothstep(.5,.8,f)*.3;h=f;g=0.;", bump: 0.004, color: (c) => c.clone().multiplyScalar(0.86) },
  clay: { code: "float f=fbm(p*4.),l=sin(p.y*60.+f*9.)*.5+.5;k=f*.35;h=f*.6+l*.25+n3(p*40.)*.15;g=0.;", bump: 0.01, color: (c) => c.clone().multiplyScalar(0.74) },
  rust: { code: "float f=fbm(p*3.4),s=smoothstep(.44,.56,f+n3(p*24.)*.14);k=s;h=s*(.4+.6*fbm(p*26.));g=s*.55;", bump: 0.012, color: () => new T.Color("#8a4218") },
  frost: { code: "float f=fbm(p*8.);vec2 c=cell(p*20.);k=f*.6;h=f*.5+(1.-c.x)*.5;g=f*.4;", bump: 0.01, color: () => new T.Color("#ffffff") },
  grass: { code: "float f=n3(p*vec3(120.,16.,120.)),m=fbm(p*3.);k=f*.6+m*.4;h=f;g=0.;", bump: 0.03, color: (c) => c.clone().multiplyScalar(0.42) },
  sand: { code: "float f=n3(p*140.),r=sin(p.x*22.+fbm(p*3.)*8.)*.5+.5;k=f*.35+r*.18;h=r*.7+f*.3;g=0.;", bump: 0.014, color: (c) => c.clone().multiplyScalar(0.72) },
};
export const SURFACES = Object.keys(HOW);

/** @param w {type, scale, strength, color}: the second color is chosen to fit when none is given. */
export function surface(m: any, w: any, base: string) {
  const how = HOW[w.type], one = (v: any, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or), second = /^#([\da-f]{3}|[\da-f]{6})$/i.test(w.color) ? new T.Color(w.color) : how.color(new T.Color(base));
  const set = new T.Vector4(1 / Math.max(0.02, one(w.scale, 1)), Math.max(0, one(w.strength, 1)), how.bump, 0);
  m.customProgramCacheKey = () => `surface ${w.type}`;
  m.onBeforeCompile = (s: any) => {
    s.uniforms.sColor = { value: second }; s.uniforms.sSet = { value: set };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vIn; varying vec3 vNo;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvIn=position; vNo=normal;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${NOISE}\nvarying vec3 vNo;
void made(vec3 p,vec3 nrm,out float h,out float k,out float g){h=0.;k=0.;g=0.;${how.code}}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat sH,sK,sG;made(vIn*sSet.x,normalize(vNo),sH,sK,sG);diffuseColor.rgb=mix(diffuseColor.rgb,sColor,clamp(sK*min(sSet.y,1.5),0.,1.));")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+sG*sSet.y,.03,1.);")
      // The height tilts the light. It fades out where it would be finer than a pixel.
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{float e=sH*sSet.z*sSet.y/sSet.x;vec3 dx=dFdx(vViewPosition),dy=dFdy(vViewPosition);float fine=clamp(.06/(length(fwidth(vIn))*sSet.x*6.+1e-5),0.,1.);
vec3 r1=cross(dy,normal),r2=cross(normal,dx);float det=dot(dx,r1);det*=(float(gl_FrontFacing)*2.-1.);vec3 gr=sign(det)*(dFdx(e)*r1+dFdy(e)*r2);normal=normalize(abs(det)*normal+gr*fine);}`);
  };
}

/** Soft organic forms: balls and thick lines that melt together, as when working with clay. balls: [x,y,z,r], or {"from","to","r","r2"} for a limb. */
export function blob(balls: any[], blend: number, detail: number): T.BufferGeometry {
  const one = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v : 0), B = balls.slice(0, 80).map((b) => { const l = Array.isArray(b), a = (l ? b.slice(0, 3) : b?.from ?? b?.at ?? [0, 0, 0]).map(one), e = (l ? a : b?.to ?? a).map(one), r = Math.max(0.005, Math.abs(one(l ? b[3] : b?.r)) || 0.3), r2 = l || b?.r2 === undefined ? r : Math.max(0.005, Math.abs(one(b.r2))); return { a, d: [e[0] - a[0], e[1] - a[1], e[2] - a[2]], e, r, r2, minus: !l && b?.minus === true }; });
  if (!B.some((b) => !b.minus)) throw new Error("it needs balls, like [0,0,0,0.5]");
  const k = Math.max(0.0001, blend), lo = [0, 1, 2].map((i) => Math.min(...B.filter((b) => !b.minus).flatMap((b) => [b.a[i] - b.r, b.e[i] - b.r2])) - k * 0.6 - 0.02), hi = [0, 1, 2].map((i) => Math.max(...B.filter((b) => !b.minus).flatMap((b) => [b.a[i] + b.r, b.e[i] + b.r2])) + k * 0.6 + 0.02);
  const cells = Math.round(58 * Math.min(1.6, Math.max(0.5, detail))), s = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / cells, n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / s) + 2);
  const far = (x: number, y: number, z: number) => {
    let v = 1e9;
    for (const b of B) {
      const px = x - b.a[0], py = y - b.a[1], pz = z - b.a[2], L = b.d[0] ** 2 + b.d[1] ** 2 + b.d[2] ** 2, t = L ? Math.min(1, Math.max(0, (px * b.d[0] + py * b.d[1] + pz * b.d[2]) / L)) : 0, d = Math.hypot(px - b.d[0] * t, py - b.d[1] * t, pz - b.d[2] * t) - (b.r + (b.r2 - b.r) * t);
      if (b.minus) { const h = Math.max(k - Math.abs(v + d), 0) / k; v = Math.max(v, -d) + (h * h * k) / 4; } else { const h = Math.max(k - Math.abs(v - d), 0) / k; v = Math.min(v, d) - (h * h * k) / 4; }
    }
    return v;
  };
  // Surface nets: one point in every cell the surface passes through, joined to its neighbours.
  const [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), at = (i: number, j: number, l: number) => i + nx * (j + ny * l), id = new Int32Array(nx * ny * nz).fill(-1), pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let l = 0; l < nz; l++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[at(i, j, l)] = far(lo[0] + i * s, lo[1] + j * s, lo[2] + l * s);
  for (let l = 0; l < nz - 1; l++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let x = 0, y = 0, z = 0, c = 0;
    for (const [a, b, d, e, f, g] of EDGES) { const u = F[at(i + a, j + b, l + d)], v = F[at(i + e, j + f, l + g)]; if (u < 0 === v < 0) continue; const t = u / (u - v); x += a + (e - a) * t; y += b + (f - b) * t; z += d + (g - d) * t; c++; }
    if (!c) continue;
    const X = lo[0] + (i + x / c) * s, Y = lo[1] + (j + y / c) * s, Z = lo[2] + (l + z / c) * s, h = s * 0.5, a = far(X + h, Y, Z) - far(X - h, Y, Z), b = far(X, Y + h, Z) - far(X, Y - h, Z), d = far(X, Y, Z + h) - far(X, Y, Z - h), q = Math.hypot(a, b, d) || 1;
    id[at(i, j, l)] = pos.length / 3; pos.push(X, Y, Z); nor.push(a / q, b / q, d / q);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let l = 1; l < nz - 1; l++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = F[at(i, j, l)] < 0;
    if (o !== F[at(i + 1, j, l)] < 0) quad(id[at(i, j - 1, l - 1)], id[at(i, j, l - 1)], id[at(i, j, l)], id[at(i, j - 1, l)], !o);
    if (o !== F[at(i, j + 1, l)] < 0) quad(id[at(i - 1, j, l - 1)], id[at(i - 1, j, l)], id[at(i, j, l)], id[at(i, j, l - 1)], !o);
    if (o !== F[at(i, j, l + 1)] < 0) quad(id[at(i - 1, j - 1, l)], id[at(i, j - 1, l)], id[at(i, j, l)], id[at(i - 1, j, l)], !o);
  }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
const EDGES = [[0, 0, 0, 1, 0, 0], [0, 1, 0, 1, 1, 0], [0, 0, 1, 1, 0, 1], [0, 1, 1, 1, 1, 1], [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [0, 0, 1, 0, 1, 1], [1, 0, 1, 1, 1, 1], [0, 0, 0, 0, 0, 1], [1, 0, 0, 1, 0, 1], [0, 1, 0, 0, 1, 1], [1, 1, 0, 1, 1, 1]];
