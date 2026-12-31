// What the fixtures at Pardon's are made of, close up: enamelled steel, pegboard, cloth, hide, oak, quilting. Fetched when the
// store is stocked (pardonsStock.ts), never before play.
//
// The models (tools/blender/pardons_in.py, pardons_room.py) carry a colour with the light already in it and a finish number (FIN, the same list
// there), which reaches the shader in the `aIn` attribute with the place on the piece in metres: aIn.xyz, and in w sixteen
// times the kind of shelving plus the finish. Everything finer than a finger is drawn here from that place or from the place
// in the store, so it costs no download, but for the weave of the cloth, the grain of
// the hide and the figure of the oak: one small sheet of ours (tools/blender/pardons_fix.py). The uneven tone comes from the town's data sheet (urbanDetail.ts), in memory already.
// Lines are ruled a pixel wide at least and fade when they get thinner than one, so nothing shimmers down an aisle.

import * as THREE from 'three';
import { assets } from '../core/assets';
import { URB } from './urbanDetail';

/** The finishes whose colour the game changes from piece to piece: cloth, hide, and oak along x and upright. */
export const TINTED = new Set([6, 8, 9, 10]);
export const SHEET = URB.tex;

const S = 256;
/** The weave, the hide, the oak: a layer each. Red and green the slope, blue the tone, alpha the height. Plain until fixSheet() has been. */
export const FIX: { value: THREE.DataArrayTexture } = { value: new THREE.DataArrayTexture(new Uint8Array(12).fill(128), 1, 1, 3) };
FIX.value.needsUpdate = true;

/** Fetch the sheet and work the slopes out of it. If it will not come, all three stay plain colour. */
export async function fixSheet(): Promise<void> {
  const b = await assets.blob('models/pardons_fix.webp');
  if (!b || b.size < 100 || !b.type.startsWith('image')) return;
  let px: Uint8ClampedArray;
  try {
    const im = await createImageBitmap(b), cv = document.createElement('canvas'); cv.width = S * 4; cv.height = S;
    const c = cv.getContext('2d', { willReadFrequently: true })!; c.drawImage(im, 0, 0, S * 4, S); im.close(); px = c.getImageData(0, 0, S * 4, S).data;
  } catch { return; }
  const at = (sq: number, x: number, y: number): number => px[((y & 255) * S * 4 + sq * S + (x & 255)) * 4], d = new Uint8Array(S * S * 12);
  [[0, 1, 1.3], [2, 2, 1.1], [3, 3, 0.4]].forEach(([h, t, k], n) => {
    for (let y = 0, o = n * S * S * 4; y < S; y++) for (let x = 0; x < S; x++, o += 4) {
      d[o] = Math.max(0, Math.min(255, 128 + (at(h, x + 1, y) - at(h, x - 1, y)) * 0.5 * k)); d[o + 1] = Math.max(0, Math.min(255, 128 + (at(h, x, y + 1) - at(h, x, y - 1)) * 0.5 * k));
      d[o + 2] = at(t, x, y); d[o + 3] = at(h, x, y);
    }
  });
  const tex = new THREE.DataArrayTexture(d, S, S, 3);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  FIX.value.dispose(); FIX.value = tex;
}

/** near: with the model's own normals (the merged far shapes have none); lite: phones and whatever is far off, one look at the sheet and no shine. */
export const HEAD = /* glsl */ `
#ifdef FX_CART
float fxA = 1.0;
#endif
uniform sampler2D uSheet; uniform highp sampler2DArray uFix;
#ifdef FX_NEAR
varying vec3 vNw;
#endif
vec3 fxS = vec3( 0.0 );
float fxLine( float d, float w, float f ) { return ( 1.0 - smoothstep( w, w + f, d ) ) * min( 1.0, 2.0 * w / f ); }
#ifdef FX_LITE
vec4 fxT( vec2 q, vec2 gx, vec2 gy, vec2 k ) { return vec4( 0.5, 0.5, 0.5, textureGrad( uSheet, q * k * 0.5, gx * k * 0.5, gy * k * 0.5 ).a ); }
#else
vec4 fxT( vec2 q, vec2 gx, vec2 gy, vec2 k ) { return textureGrad( uSheet, q * k, gx * k, gy * k ); }
#endif
/** A layer of our own sheet: 0 the weave, 1 the hide, 2 the oak; k its turns to a metre. */
vec4 fxM( vec2 q, vec2 gx, vec2 gy, vec2 k, float n ) { return textureGrad( uFix, vec3( q * k, n ), gx * k, gy * k ); }
/** How the light falls on a slope: the ceiling, and a little more from the windows at the front. */
float fxE( vec3 n ) { return 0.7 + 0.3 * n.y - 0.09 * n.z + 0.05 * n.x; }`;

/**
 * A shopping cart is a few flat sheets (finishes 11 its sides, 12 its ends, 13 what is level) with the wires ruled on them by place, `w`
 * metres on the cart, and the rest cut away. From further off every other wire goes, then every other of those, so that what is
 * left is never thinner than a pixel. The answer is how much of the pixel is wire.
 */
export const WIRE = /* glsl */ `
float fxWire( float u, float pitch, float r ) {
  float f = max( fwidth( u ), 1e-5 ); pitch *= exp2( max( 0.0, ceil( log2( f * 3.2 / pitch ) ) ) );
  float w = max( r, 0.55 * f ); return 1.0 - smoothstep( w - 0.5 * f, w + 0.5 * f, abs( fract( u / pitch ) - 0.5 ) * pitch );
}
float fxMesh( float fin, vec3 w ) {
  vec2 a = fin == 11.0 ? w.xy : fin == 12.0 ? w.zy : w.zx;
  return max( fxWire( a.x, 0.027, 0.0017 ), fxWire( a.y, fin == 13.0 ? 0.11 : 0.083, 0.0021 ) );
}`;

const START = /* glsl */ `
{
  float fin = floor( vKd.y + 0.5 );
#ifdef FX_CART
  if ( fin > 10.5 && fin < 13.5 ) { fxA = fxMesh( fin, vIn ); if ( fxA < 0.2 ) discard; fin = 5.0; }
#endif
  vec3 P = vLmW, gX = dFdx( P ), gY = dFdy( P ), fp = max( abs( gX ) + abs( gY ), vec3( 1e-4 ) );
#ifdef FX_NEAR
  vec3 N = normalize( vNw );
#ifdef FX_CART
  if ( ! gl_FrontFacing ) N = - N;
#endif
#else
  vec3 N = normalize( cross( gX, gY ) );
#endif
  vec3 aN = abs( N ), b = vec3( 0.0 );
  bool up = aN.y > 0.66, side = ! up && aN.x > aN.z;
  vec2 q = up ? P.xz : side ? P.zy : P.xy, gx = up ? gX.xz : side ? gX.zy : gX.xy, gy = up ? gY.xz : side ? gY.zy : gY.xy, fq = up ? fp.xz : side ? fp.zy : fp.xy;
  float cav = 1.0, gl = 0.0, ro = 0.1, f0 = 0.05, px = max( fq.x, fq.y );
  vec2 rg = vec2( 0.0 );`;

const KIT = /* glsl */ `
  if ( fin == 1.0 ) {
    // Enamelled steel: old rings and grime, a hair of a gap where two sections meet.
#ifdef FX_LITE
    diffuseColor.rgb *= vec3( 0.985, 0.98, 0.965 );
#else
    diffuseColor.rgb *= mix( vec3( 1.02 ), vec3( 0.91, 0.895, 0.86 ), smoothstep( 0.4, 0.78, fxT( q, gx, gy, vec2( 0.8 ) ).a ) );
#endif
    if ( vKd.x < 2.5 ) diffuseColor.rgb *= 1.0 - 0.6 * fxLine( 0.61 - abs( vIn.z ), 0.0012, fp.z );
    gl = 0.35; ro = 0.13;
  } else if ( fin == 2.0 ) {
    // Pegboard: a hole an inch.
    vec2 h = ( fract( vec2( vIn.z, vIn.y ) / 0.0254 ) - 0.5 ) * 0.0254, fh = vec2( vKd.x > 2.5 ? fp.x : fp.z, fp.y );
    float f = max( fh.x, fh.y ), hole = 1.0 - smoothstep( 0.0031 - 0.5 * f, 0.0031 + 0.5 * f, length( h ) );
    diffuseColor.rgb *= 1.0 - mix( 0.8 * hole, 0.045, smoothstep( 0.004, 0.0095, f ) );
  } else if ( fin == 3.0 && vKd.x < 0.5 ) {
    // The front posts of the carpet racks, a hole every two inches.
    vec2 h = vec2( abs( vIn.x ) - 1.2, ( fract( vIn.y / 0.0508 ) - 0.5 ) * 0.0508 ); float f = max( fp.x, fp.y );
    diffuseColor.rgb *= 1.0 - 0.85 * ( 1.0 - smoothstep( 0.0085 - 0.5 * f, 0.0085 + 0.5 * f, length( h * vec2( 1.0, 0.8 ) ) ) ) * smoothstep( 0.024, 0.008, f );
    diffuseColor.rgb *= 0.9 + 0.2 * fxT( q, gx, gy, vec2( 0.8 ) ).a; gl = 0.35; ro = 0.14;
  } else if ( fin == 3.0 ) {
    // The posts, a row of slots up each half.
    float d = abs( ( vKd.x > 2.5 ? 0.585 : 0.61 ) - abs( vIn.z ) );
    if ( vKd.x < 2.5 ) d = abs( d - 0.0085 );
    float sl = fxLine( d, 0.0016, vKd.x > 2.5 ? fp.x : fp.z ) * smoothstep( 0.0, 0.1, abs( fract( vIn.y / 0.0254 ) - 0.5 ) - 0.2 ) * smoothstep( 0.012, 0.004, fp.y );
    diffuseColor.rgb *= 1.0 - 0.72 * sl; gl = 0.35; ro = 0.12;
  } else if ( fin == 4.0 ) {
    // Red paint where shoes, carts and the floor polisher get at it.
    vec4 s = fxT( q, gx, gy, vec2( 0.45, 2.6 ) ), s2 = fxT( q, gx, gy, vec2( 2.3, 5.5 ) );
    float lo = 1.0 - smoothstep( 0.0, 0.11, vIn.y ), rub = smoothstep( 0.42, 0.62, s.a ) * ( 0.35 + 0.65 * lo );
    diffuseColor.rgb *= 1.0 - 0.55 * rub;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.33, 0.31 ) * dot( diffuseColor.rgb, vec3( 2.2 ) ), 0.75 * lo * smoothstep( 0.54, 0.62, s2.a ) );
    diffuseColor.rgb *= 0.94 + 0.1 * s2.a; gl = 0.4; ro = 0.14;
  } else if ( fin == 5.0 ) {
    vec4 s = fxT( q, gx, gy, vec2( 1.3 ) );
    diffuseColor.rgb *= 0.78 + 0.16 * s.a; gl = 1.0; f0 = 0.3; ro = 0.1;
  } else if ( fin == 6.0 ) {
    // Woven cloth, no two threads quite the same, and rubbed paler where it is sat on.
    vec4 s = fxM( q, gx, gy, vec2( 8.3 ), 0.0 ), w = fxT( q, gx, gy, vec2( 0.42 ) );
#ifndef FX_LITE
    // (The same sheet again, turned and a third smaller: its thick threads never fall in the same place twice, or they make a plaid.)
    s.b = mix( s.b, fxM( q.yx + 0.37, gx.yx, gy.yx, vec2( 5.13 ), 0.0 ).b, 0.5 );
#endif
    diffuseColor.rgb *= ( 0.9 + 0.2 * w.a ) * ( 0.7 + 1.05 * s.b );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.34 ) ) ) * 1.12, 0.14 );
    rg = ( s.rg - 0.502 ) * 0.9 + ( w.rg - 0.5 ) * 0.34;
#ifdef FX_NEAR
    float rim = 1.0 - abs( dot( normalize( cameraPosition - P ), N ) );
    diffuseColor.rgb *= 1.0 + 0.45 * rim * rim * rim;
#endif
  } else if ( fin == 8.0 ) {
    // Something like leather: a pebbled grain, soft creases, a dull shine that sits on top of the grain.
    vec4 s = fxM( q, gx, gy, vec2( 5.9 ), 1.0 ), w = fxT( q, gx, gy, vec2( 0.63 ) );
    diffuseColor.rgb *= ( 0.84 + 0.3 * w.a ) * ( 0.72 + 0.4 * s.a );
    rg = ( s.rg - 0.502 ) * 0.62 + ( w.rg - 0.5 ) * 0.5; gl = 0.35 + 0.4 * s.a; ro = 0.2;
  } else if ( fin == 9.0 || fin == 10.0 ) {
    // Oak: loops up the heart of each board, straight grain at its edges. A board is 0.24 m wide, and each is cut from somewhere else.
    bool X = fin == 9.0;
    vec2 g = X ? ( up ? P.xz : side ? P.zy : P.xy ) : side ? P.yz : up ? P.xz : P.yx, dx = X ? ( up ? gX.xz : side ? gX.zy : gX.xy ) : side ? gX.yz : up ? gX.xz : gX.yx, dy = X ? ( up ? gY.xz : side ? gY.zy : gY.xy ) : side ? gY.yz : up ? gY.xz : gY.yx;
    if ( X && ! up ) g.y = vIn.y - 0.119;
    float bd = floor( g.y / 0.24 ), own = tagHash( vec2( bd, X && ! up ? floor( P.x * 0.5 + P.z ) : 3.0 ) ); g.x += own * 0.9;
    vec4 s = fxM( g, dx, dy, vec2( 1.11, 4.17 ), 2.0 );
    diffuseColor.rgb *= mix( vec3( 0.42, 0.33, 0.26 ), vec3( 1.3, 1.29, 1.26 ), clamp( ( s.b - 0.12 ) * 1.18, 0.0, 1.0 ) ) * ( 0.95 + 0.1 * own );
#ifndef FX_LITE
    diffuseColor.rgb *= 0.93 + 0.14 * fxT( g, dx, dy, vec2( 0.4, 1.3 ) ).a;
#endif
    gl = 0.55; ro = 0.11;
  } else if ( fin == 11.0 || fin == 12.0 ) {
    // Quilting: diamonds on top, upright pads round the sides. Every so often one is still in its plastic.
    vec4 s = fxT( q, gx, gy, vec2( 1.1 ) );
    float e, along = side ? vIn.z : vIn.x;
    if ( fin == 11.0 ) {
      vec2 u = fract( vec2( vIn.x + vIn.z, vIn.x - vIn.z ) / 0.17 ) - 0.5;
      e = 0.5 - max( abs( u.x ), abs( u.y ) ); float k = 0.95 * smoothstep( 0.03, 0.005, px );
      if ( up ) b.xz -= vec2( u.x + u.y, u.x - u.y ) * k * smoothstep( 0.0, 0.1, e );
    } else {
      float u = fract( along / 0.105 ) - 0.5; e = min( 0.5 - abs( u ), 0.4 ) ;
      vec3 t = vec3( side ? 0.0 : 1.0, 0.0, side ? 1.0 : 0.0 );
      b -= t * u * 0.9; b.y -= ( vIn.y - 0.45 ) * 3.4;
    }
    cav = mix( 0.74, 1.0, smoothstep( 0.0, 0.085, e ) ); cav = mix( cav, 0.96, smoothstep( 0.006, 0.02, px ) );
    diffuseColor.rgb *= 0.97 + 0.06 * s.b;
    float cell = floor( ( uLmT.x - P.x - 61.6 ) / 2.5 );
    if ( mod( cell, 4.0 ) == 1.0 ) {
      vec4 c = fxT( q, gx, gy, vec2( 0.52, 0.75 ) );
      gl = 1.0; ro = 0.05; rg = ( c.rg - 0.5 ) * 0.62; cav = mix( cav, 0.96, 0.45 );
    }
  } else if ( fin == 13.0 ) {
    // Ticking and piping: a close stripe in the weave.
    vec4 s = fxM( q, gx, gy, vec2( 11.0 ), 0.0 );
    diffuseColor.rgb *= ( 0.8 + 0.5 * s.b ) * ( 1.0 + 0.09 * smoothstep( 0.006, 0.002, px ) * sin( q.x * 520.0 ) );
  } else if ( fin == 14.0 ) {
    // Moulded plastic and paint baked on: dull, handled.
    diffuseColor.rgb *= 0.9 + 0.2 * fxT( q, gx, gy, vec2( 0.9 ) ).a; gl = 0.34; ro = 0.16;
  }`;

/** The room (pd_int, tools/blender/pardons_room.py): its own list of finishes, by the height above the floor and the place in the store. */
const ROOMS = /* glsl */ `
  float hi = P.y - uLmY;
  if ( fin == 1.0 ) {
    // Block walls under many coats of paint: the joints struck hollow, each block a hair off its neighbours, carts and shoes low down.
    vec2 g = vec2( side ? P.z : P.x, hi ) / vec2( 0.4064, 0.2032 ), fg = vec2( fq.x, fp.y ); g.x += 0.5 * mod( floor( g.y ), 2.0 );
    vec2 id = floor( g ), e = fract( g ) - 0.5, d = ( 0.5 - abs( e ) ) * vec2( 0.4064, 0.2032 );
    float j = max( fxLine( d.x, 0.0045, fg.x ), fxLine( d.y, 0.0045, fg.y ) ), n = tagHash( id );
    diffuseColor.rgb *= ( 1.0 - 0.17 * j ) * ( 0.975 + 0.05 * n );
    vec4 s = fxT( q, gx, gy, vec2( 1.7 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.19, 0.175 ), hi > 0.95 ? 0.0 : 0.34 * smoothstep( 0.55, 0.7, fxT( q, gx, gy, vec2( 0.55, 3.4 ) ).a ) * smoothstep( 0.95, 0.25, hi ) );
    rg = ( s.rg - 0.5 ) * 0.42 * smoothstep( 0.02, 0.004, px );
    vec2 lip = sign( e ) * vec2( smoothstep( 0.011, 0.003, d.x ), smoothstep( 0.011, 0.003, d.y ) ) * smoothstep( 0.012, 0.004, px );
    rg -= lip * 0.6;
  } else if ( fin == 3.0 ) {
    // Red laminate: a dull sheen, scuffed where carts and boots go by.
    vec4 s = fxT( q, gx, gy, vec2( 0.4, 3.0 ) );
    float lo = smoothstep( 0.42, 0.1, hi );
    diffuseColor.rgb *= 0.93 + 0.12 * fxT( q, gx, gy, vec2( 0.5 ) ).a;
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.45 + 0.05, smoothstep( 0.48, 0.66, s.a ) * ( 0.1 + 0.75 * lo ) );
    gl = 0.6; ro = 0.16;
  } else if ( fin == 4.0 ) {
    // Stainless, brushed along its length.
    diffuseColor.rgb *= 0.72 + 0.14 * fxT( q, gx, gy, up ? vec2( 3.0, 0.4 ) : vec2( 0.4, 6.0 ) ).a; gl = 1.0; f0 = 0.3; ro = 0.13;
  } else if ( fin == 5.0 ) {
    // The belt: fine ribs across, paler down the middle where everything lands.
    diffuseColor.rgb *= ( 0.8 + 0.4 * fxT( q, gx, gy, vec2( 0.7 ) ).a ) * ( 1.0 + 0.3 * smoothstep( 0.0045, 0.0015, fp.z ) * sin( P.z * 785.0 ) );
    gl = 0.3; ro = 0.3;
  } else if ( fin == 6.0 ) { gl = 1.5; f0 = 0.09; ro = 0.03; }
  else if ( fin == 8.0 ) {
    vec4 s = fxT( q, gx, gy, vec2( 0.5, 2.8 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.19, 0.18 ), 0.4 * smoothstep( 0.45, 0.7, s.a ) ); gl = 0.2; ro = 0.3;
  } else if ( fin == 9.0 ) {
    vec4 s = fxT( q, gx, gy, vec2( 0.6, 2.2 ) );
    diffuseColor.rgb *= 0.94 + 0.1 * s.a; diffuseColor.rgb *= 1.0 - 0.3 * smoothstep( 0.5, 0.68, s.a ) * smoothstep( 1.3, 0.3, hi ); gl = 0.4; ro = 0.18;
  } else if ( fin == 10.0 ) {
    diffuseColor.rgb *= 0.95 + 0.1 * fxT( q, gx, gy, vec2( 0.7 ) ).a; gl = 0.4; ro = 0.16;
  } else if ( fin == 11.0 ) {
    // Boxes under stretch film, wound round and round.
    vec4 s = fxT( q, gx, gy, vec2( 0.35, 2.4 ) ), w = fxT( q, gx, gy, vec2( 1.3, 0.7 ) );
    diffuseColor.rgb *= 1.0 - 0.3 * max( fxLine( abs( fract( hi / 0.27 ) - 0.5 ) * 0.27, 0.004, fp.y ), fxLine( abs( fract( q.x / 0.38 ) - 0.5 ) * 0.38, 0.003, fq.x ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.72, 0.74, 0.75 ), 0.22 + 0.4 * smoothstep( 0.5, 0.75, s.a ) );
    rg = ( s.rg - 0.5 ) * 0.9 + ( w.rg - 0.5 ) * 0.5; gl = 1.2; ro = 0.06;
  } else if ( fin == 12.0 ) {
    vec2 g = vec2( q.x / 0.38, ( up ? q.y : hi ) / 0.27 );
    diffuseColor.rgb *= ( 0.92 + 0.16 * tagHash( floor( g + 0.5 ) ) ) * ( 1.0 - 0.45 * max( fxLine( abs( fract( g.y ) - 0.5 ) * 0.27, 0.003, up ? fq.y : fp.y ), fxLine( abs( fract( g.x ) - 0.5 ) * 0.38, 0.003, fq.x ) ) );
  }`;

const END = /* glsl */ `
#ifdef FX_LITE
  if ( fin > 5.5 ) {
#else
  if ( fin > 0.5 && fin != 2.0 ) {
#endif
    rg *= smoothstep( 0.6, 0.88, max( aN.x, max( aN.y, aN.z ) ) );                    // (nothing smeared round a corner)
    b += up ? vec3( - rg.x, 0.0, - rg.y ) : side ? vec3( 0.0, - rg.y, - rg.x ) : vec3( - rg.x, - rg.y, 0.0 );
    vec3 N2 = normalize( N - b );
    diffuseColor.rgb *= cav * fxE( N2 ) / fxE( N );
#ifndef FX_LITE
    if ( gl > 0.0 ) {
      // What shines gives back the lamps, over and over down the ceiling (as the floor does).
      vec3 V = normalize( P - cameraPosition ), R = reflect( V, N2 );
      float fr = gl * ( f0 + ( 0.55 - f0 ) * pow( 1.0 - clamp( - dot( V, N2 ), 0.0, 1.0 ), 5.0 ) ), sheen = 0.22 + 0.25 * R.y;
      if ( R.y > 0.05 ) {
        bool low = uLmT.y - P.z > - 9.0 && uLmT.x - P.x < 60.0; float t = ( uLmY + ( low ? 3.29 : 4.29 ) - P.y ) / R.y; vec2 h = vec2( uLmT.x, uLmT.y ) - ( P.xz + R.xz * t );
        vec2 g = vec2( mod( h.x - 0.6, 3.6 ) - 1.8, mod( h.y + 12.0, 2.4 ) - 1.2 ); float w = 0.06 + ro * t;
        sheen += 1.35 * ( 1.0 - smoothstep( 0.3 - w, 0.3 + w, abs( g.x ) ) ) * ( 1.0 - smoothstep( 0.6 - w, 0.6 + w, abs( g.y ) ) ) * step( h.y, - 0.3 );
      }
      fxS = ( f0 > 0.2 ? diffuseColor.rgb * 2.4 : vec3( 1.0 ) ) * sheen * fr * smoothstep( 0.0, 0.12, dot( vColor.rgb, vec3( 0.7 ) ) );
    }
#endif
  }
}`;

export const BODY = START + KIT + END, ROOM = START + ROOMS + END;
