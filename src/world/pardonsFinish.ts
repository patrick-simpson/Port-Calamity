// What the fixtures at Pardon's are made of, close up: enamelled steel, pegboard, cloth, hide, oak, quilting. Fetched when the
// store is stocked (pardonsStock.ts), never before play.
//
// The models (tools/blender/pardons_in.py) carry a colour with the light already in it and a finish number (FIN, the same list
// there), which reaches the shader in the `aIn` attribute with the place on the piece in metres: aIn.xyz, and in w sixteen
// times the kind of shelving plus the finish. Everything finer than a finger is drawn here from that place or from the place
// in the store, so it costs no download. The uneven tone comes from the town's data sheet (urbanDetail.ts), in memory already.
// Lines are ruled a pixel wide at least and fade when they get thinner than one, so nothing shimmers down an aisle.

import { URB } from './urbanDetail';

/** The finishes whose colour the game changes from piece to piece: cloth, hide, and oak along x and upright. */
export const TINTED = new Set([6, 8, 9, 10]);
export const SHEET = URB.tex;

/** near: with the model's own normals (the merged far shapes have none); lite: phones and whatever is far off, one look at the sheet and no shine. */
export const HEAD = /* glsl */ `
uniform sampler2D uSheet;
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
/** How the light falls on a slope: the ceiling, and a little more from the windows at the front. */
float fxE( vec3 n ) { return 0.7 + 0.3 * n.y - 0.09 * n.z + 0.05 * n.x; }`;

export const BODY = /* glsl */ `
{
  float fin = floor( vKd.y + 0.5 );
  vec3 P = vLmW, gX = dFdx( P ), gY = dFdy( P ), fp = max( abs( gX ) + abs( gY ), vec3( 1e-4 ) );
#ifdef FX_NEAR
  vec3 N = normalize( vNw );
#else
  vec3 N = normalize( cross( gX, gY ) );
#endif
  vec3 aN = abs( N ), b = vec3( 0.0 );
  bool up = aN.y > 0.66, side = ! up && aN.x > aN.z;
  vec2 q = up ? P.xz : side ? P.zy : P.xy, gx = up ? gX.xz : side ? gX.zy : gX.xy, gy = up ? gY.xz : side ? gY.zy : gY.xy, fq = up ? fp.xz : side ? fp.zy : fp.xy;
  float cav = 1.0, gl = 0.0, ro = 0.1, f0 = 0.05, px = max( fq.x, fq.y );
  vec2 rg = vec2( 0.0 );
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
    vec4 s = fxT( q, gx, gy, vec2( 2.9 ) ), w = fxT( q, gx, gy, vec2( 0.42 ) );
    vec2 t = q * 1396.0; float f = smoothstep( 0.0024, 0.0009, px );
    diffuseColor.rgb *= ( 0.9 + 0.2 * w.a ) * ( 1.0 + 0.34 * ( s.b - 0.5 ) ) * ( 1.0 + 0.16 * f * sin( t.x ) * sin( t.y ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.34 ) ) ) * 1.12, 0.14 );
    rg = ( s.rg - 0.5 ) * 0.5 + ( w.rg - 0.5 ) * 0.34;
#ifdef FX_NEAR
    float rim = 1.0 - abs( dot( normalize( cameraPosition - P ), N ) );
    diffuseColor.rgb *= 1.0 + 0.45 * rim * rim * rim;
#endif
  } else if ( fin == 8.0 ) {
    // Something like leather: a pebbled grain, soft creases, a dull shine.
    vec4 s = fxT( q, gx, gy, vec2( 4.2 ) ), w = fxT( q, gx, gy, vec2( 0.63 ) );
    diffuseColor.rgb *= ( 0.84 + 0.3 * w.a ) * ( 0.9 + 0.2 * s.b );
    rg = ( s.rg - 0.5 ) * 0.4 + ( w.rg - 0.5 ) * 0.5; gl = 0.62; ro = 0.2;
  } else if ( fin == 9.0 || fin == 10.0 ) {
    // Oak, more or less: figure, streaks, pores, along the length of each board.
    bool X = fin == 9.0;
    vec2 g = X ? ( up ? P.xz : side ? P.zy : P.xy ) : side ? P.yz : up ? P.xz : P.yx, dx = X ? ( up ? gX.xz : side ? gX.zy : gX.xy ) : side ? gX.yz : up ? gX.xz : gX.yx, dy = X ? ( up ? gY.xz : side ? gY.zy : gY.xy ) : side ? gY.yz : up ? gY.xz : gY.yx;
    g += X && ! up ? vec2( 0.37, 0.61 ) * floor( ( vIn.y - 0.119 ) / 0.24 ) : vec2( 0.0 );
    float a = fxT( g, dx, dy, vec2( 0.21, 1.3 ) ).a, k = fxT( g, dx, dy, vec2( 0.5, 8.0 ) ).a, ring = 0.5 + 0.5 * sin( g.y * 95.0 + a * 30.0 );
    float m = clamp( 0.42 + 0.5 * ( ring * ring - 0.4 ) + 2.0 * ( k - 0.5 ), 0.0, 1.0 );
    diffuseColor.rgb *= mix( vec3( 0.7, 0.61, 0.53 ), vec3( 1.14, 1.12, 1.07 ), m );
#ifndef FX_LITE
    diffuseColor.rgb *= 1.0 - 0.3 * smoothstep( 0.52, 0.75, fxT( g, dx, dy, vec2( 1.7, 21.0 ) ).b ) * ( 1.0 - 0.6 * m );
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
    vec4 s = fxT( q, gx, gy, vec2( 2.9 ) );
    diffuseColor.rgb *= ( 1.0 + 0.3 * ( s.b - 0.5 ) ) * ( 1.0 + 0.09 * smoothstep( 0.006, 0.002, px ) * sin( q.x * 520.0 ) );
  }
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
        float t = ( uLmY + 4.29 - P.y ) / R.y; vec2 h = vec2( uLmT.x, uLmT.y ) - ( P.xz + R.xz * t );
        vec2 g = vec2( mod( h.x - 0.6, 3.6 ) - 1.8, mod( h.y + 12.0, 2.4 ) - 1.2 ); float w = 0.06 + ro * t;
        sheen += 1.35 * ( 1.0 - smoothstep( 0.3 - w, 0.3 + w, abs( g.x ) ) ) * ( 1.0 - smoothstep( 0.6 - w, 0.6 + w, abs( g.y ) ) ) * step( h.y, - 10.0 );
      }
      fxS = ( f0 > 0.2 ? diffuseColor.rgb * 2.4 : vec3( 1.0 ) ) * sheen * fr * smoothstep( 0.0, 0.12, dot( vColor.rgb, vec3( 0.7 ) ) );
    }
#endif
  }
}`;
