// What Pardon's is made of on the outside: panels, block, concrete, steel, glass and the small lettering. Loaded with the
// store's models (pardonsStore.ts), never before play.
//
// The models (tools/blender/pardons_out.py) carry a colour with the shade already in it and a finish number in the
// colour's alpha. Everything finer than a hand is drawn here by position in the store's own frame (metres), so it costs
// no download and no texture coordinates: panel joints, slab joints, door ribs, louvres, blocks, streaks, scuffs. The
// uneven tone comes from the town's own data sheet (urbanDetail.ts), which is in memory already.
// Lines are ruled as wide as a pixel at least and fade as they get thinner than one, so nothing shimmers from the road.

import * as THREE from 'three';
import { URB } from './urbanDetail';
import { SNOW_U } from './snowCover';
import { CORRALS, LOT_LAMPS, PD, POSTS, ROAD_SIGN } from './pardonsSite';
import { WALL_WASH } from './pardonsLot';

const HEAD_V = '#include <common>\nvarying vec3 vP; varying vec3 vQ;';
const BODY_V = '#include <begin_vertex>\nvP = position; vQ = normal;';
const HEAD_F = /* glsl */ `#include <common>
varying vec3 vP; varying vec3 vQ;
uniform sampler2D uSheet; uniform float uNight, uWet; uniform vec2 uSnowAt;
${WALL_WASH}
float pHash( float a, float b ) { return fract( sin( a * 127.1 + b * 311.7 ) * 43758.5453 ); }
float pLine( float d, float w, float f ) { return ( 1.0 - smoothstep( w, w + f, d ) ) * min( 1.0, 2.0 * w / f ); }
float pNear( float x, float per ) { return abs( fract( x / per + 0.5 ) - 0.5 ) * per; }`;
/** The store stands turned half round: its x and z are the world's, negated. */
const NORMAL_F = /* glsl */ `#include <normal_fragment_maps>
#ifndef LITE
normal = normalize( normal + ( viewMatrix * vec4( - oB.x, oB.y, - oB.z, 0.0 ) ).xyz );
#endif`;

const OUT_F = /* glsl */ `#include <color_fragment>
diffuseColor.a = 1.0;
float fin = floor( vColor.a * 16.0 + 0.5 ), oR = 0.85, oM = 0.0, day = 1.0 - uNight, pdSnow = 1.0;
vec3 oE = vec3( 0.0 ), oB = vec3( 0.0 ), aN = abs( vQ );
bool flatOn = aN.y > 0.7, side = aN.x > aN.z;
vec2 q = flatOn ? vP.xz : side ? vP.zy : vP.xy, fq = max( fwidth( q ), vec2( 1e-4 ) );
bool grit = fin == 5.0 || fin == 7.0;
vec4 s1 = texture2D( uSheet, q * 0.083 + fin * 0.37 );
#ifdef LITE
vec4 s2 = s1.aaaa;
#else
vec4 s2 = texture2D( uSheet, grit ? q * 0.62 : fin == 11.0 ? q * vec2( 0.9, 0.5 ) : vec2( q.x * 0.43, q.y * 0.031 ) );
#endif
float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.5, 0.2 ) );
if ( fin == 1.0 ) {
  // Painted metal panels: a joint every 2.875 m, each panel a shade off the next, rain marks under the cap.
  float a = side ? vP.z - ${PD.SBZ.toFixed(1)} : vP.x, k = floor( a / 2.875 );
  float j = pLine( pNear( a, 2.875 ), 0.005, fq.x ) * float( vP.y > 4.46 || lum > 0.4 ), lit = 1.0 - smoothstep( 0.004, 0.03, abs( pNear( a, 2.875 ) - 0.012 ) );
  float white = smoothstep( 0.35, 0.55, lum );
  float run = smoothstep( 0.46, 0.72, s2.a ) * smoothstep( 4.6, 8.4, vP.y ) + 0.8 * smoothstep( 0.5, 0.75, s2.a ) * smoothstep( 1.6, 3.8, vP.y ) * float( vP.y < 3.9 );
  diffuseColor.rgb *= 1.0 - 0.62 * j;
  diffuseColor.rgb *= 0.965 + 0.035 * pHash( k, side ? 3.0 : 1.0 ) + 0.05 * ( s1.a - 0.5 );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.84, 0.825, 0.785 ), 0.5 * run * white );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.74, 0.72, 0.67 ), smoothstep( 0.75, 0.0, vP.y ) * ( 0.35 + 0.5 * s1.a ) );
  oR = 0.36 + 0.22 * s1.a; oB.xyz = ( side ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 ) ) * ( pHash( k, 5.0 ) - 0.5 ) * 0.02; oB.y += ( pHash( k, 9.0 ) - 0.5 ) * 0.02;
  if ( vQ.z > 0.4 && vP.z > 1.0 ) {
    // The front looks north and never gets the sun: a steady lift by day; by night what the letters throw back.
    float h = 0.0;
    if ( vP.y > 4.45 && white > 0.5 ) {
      h = texture2D( uHalo, vec2( vP.x / ${PD.SEW.toFixed(1)}, ( vP.y - 4.45 ) / 3.97 ) ).r;
      diffuseColor.rgb *= 1.0 - 0.2 * h * day;
    }
    float up = vP.y > 4.4 ? exp( - ( vP.y - 4.45 ) * 0.9 ) : 1.0;
    oE = diffuseColor.rgb * ( 0.2 * day * vQ.z + uNight * ( white > 0.5 ? vec3( 0.075, 0.07, 0.065 ) + 0.11 * up + vec3( 0.62, 0.1, 0.09 ) * h : vec3( 0.16 ) ) );
  }
} else if ( fin == 2.0 ) {
  oR = 0.3; oE = diffuseColor.rgb * ( 0.16 * day + 0.85 * uNight );
} else if ( fin == 3.0 ) {
  // The canopy's lights: a prismatic lens, a little brighter at its middle.
  float cx = abs( fract( vP.x / 3.8333 ) - 0.5 ) * 3.8333;
  float rim = smoothstep( 0.6, 0.35, cx ) * 0.3 + 0.7;
  diffuseColor.rgb *= 0.2; oE = vec3( 1.0, 0.965, 0.89 ) * rim * mix( 0.8, 1.7, uNight );
} else if ( fin == 4.0 ) {
  oR = 0.25; oE = vec3( 1.0, 0.93, 0.8 ) * mix( 0.06, 2.0, uNight );
} else if ( fin == 5.0 ) {
  // Poured concrete: saw cuts, slabs that dried differently, old spills, grit.
  float t = 0.0;
  if ( flatOn ) {
    vec2 c = floor( q / 1.5 );
    t = max( pLine( pNear( q.x, 1.5 ), 0.006, fq.x ), pLine( pNear( q.y, 1.5 ), 0.006, fq.y ) );
    diffuseColor.rgb *= 0.95 + 0.09 * pHash( c.x, c.y );
  }
  diffuseColor.rgb *= ( 1.0 - 0.45 * t ) * mix( 1.0, 0.72, smoothstep( 0.5, 0.78, s1.a ) ) * ( 0.88 + 0.26 * s2.b );
  diffuseColor.rgb *= mix( vec3( 1.03, 1.0, 0.95 ), vec3( 0.97, 1.0, 1.02 ), s2.a );
  // Every post stands in its own bit of shade; trailers leave their tyres in front of each door.
  if ( vP.z > 4.9 && vP.z < 6.0 && vP.x < 22.3 ) diffuseColor.rgb *= 1.0 - 0.5 * smoothstep( 0.34, 0.13, length( vec2( pNear( vP.x - ${POSTS.x0.toFixed(4)}, ${POSTS.step.toFixed(4)} ), vP.z - 5.3 ) ) );
  if ( vP.z < - 64.6 && flatOn && abs( vP.x - 65.0 ) < 8.5 ) {
    // (No door is used as much as the next, and nobody backs in twice on the same line.)
    float bay = floor( ( vP.x - 56.0 ) / 6.0 ), much = 0.14 + 0.24 * pHash( bay, 2.0 ), drift = 0.5 * ( s1.a - 0.5 ) + 0.05 * ( vP.z + 64.6 ) * ( pHash( bay, 7.0 ) - 0.5 );
    diffuseColor.rgb *= 1.0 - much * smoothstep( 0.42, 0.08, abs( pNear( vP.x - 59.0 + drift, 6.0 ) - 0.95 ) ) * smoothstep( - 73.6, - 67.0 - 4.0 * pHash( bay, 4.0 ), vP.z ) * ( 0.3 + 1.1 * s2.a );
  }
  oR = 0.94 - 0.12 * s1.a;
  if ( flatOn && vP.y < 0.2 ) {
    // Shovelled where people and trucks go, wet there, and the snow left along the wall and the kerb. How far into what the shovel
    // left (metres); nothing under the canopy, everything round the east side, where nobody walks.
    bool roofed = vP.z > 0.0 && vP.z < 3.05 && vP.x > - 0.05 && vP.x < 23.05;
    if ( uSnowAt.x > 0.003 ) {
      float left = vP.z < - 60.0 ? ( vP.x < 53.0 ? 0.3 : min( ( abs( vP.x - 65.0 ) < 9.0 ? pNear( vP.x - 59.0, 6.0 ) : 3.0 ) - 1.75, vP.z + 72.8 ) )
        : vP.x < 0.0 && vP.z < 1.6 ? 1.5 : vP.x > 23.0 ? max( 0.85 - vP.z, vP.z - 3.05 ) : min( vP.z - 4.7, min( abs( vP.x - 5.0 ), abs( vP.x - 18.0 ) ) - 1.9 );
      left += 1.5 * ( s1.a - 0.5 ) + 0.5 * ( s2.a - 0.5 );
      pdSnow = roofed ? 0.0 : max( smoothstep( - 0.12, 0.3, left ), 0.42 * smoothstep( - 1.1, - 0.2, left ) );
    }
    float w = max( smoothstep( 0.02, 0.3, uSnowAt.x ), uWet ) * ( roofed ? 0.35 : 1.0 ), film = uWet * smoothstep( 0.42, 0.6, s1.a ) * ( roofed ? 0.0 : 1.0 );
    diffuseColor.rgb *= 1.0 - 0.36 * w; oR *= 1.0 - 0.5 * w; oR = mix( oR, 0.07, film );
  }
  if ( flatOn ) oB.xz = ( s2.rg - 0.5 ) * 0.55 * ( 1.0 - 0.85 * uWet ) * smoothstep( 0.02, 0.004, max( fq.x, fq.y ) );
} else if ( fin == 6.0 ) {
  oM = 0.6; oR = 0.34 + 0.16 * s1.a;
} else if ( fin == 7.0 ) {
  // Roofing sheet in rolls, no two weathered alike, their laps gone black; newer squares over old leaks; rings where puddles
  // dried round the drains; the paler pads people walk on to the units.
  float roll = floor( ( vP.x + 0.6 ) / 3.0 ), z1 = vP.z + 13.0 * pHash( roll, 3.0 ), bit = floor( z1 / 15.0 );
  float lap = max( pLine( pNear( vP.x + 0.6, 3.0 ), 0.045, fq.x ), pLine( pNear( z1, 15.0 ), 0.045, fq.y ) );
  vec2 pc = floor( q / 9.0 ), pi2 = abs( q - ( pc + 0.5 ) * 9.0 + 2.0 * vec2( pHash( pc.x, pc.y ), pHash( pc.y, pc.x ) ) - 1.0 );
  float patch1 = step( 0.72, pHash( pc.x + 3.0, pc.y ) ) * smoothstep( 0.04 + fq.x, 0.0, max( pi2.x - 1.3, pi2.y - 0.9 ) );
  float pool = length( vec2( pNear( vP.x - 12.0, 23.0 ), pNear( vP.z + 16.0, 30.0 ) ) ) + 5.0 * ( s1.a - 0.5 );
  float pads = float( vP.z < - 8.0 && vP.z > - 57.0 ) * smoothstep( 0.42 + fq.y, 0.42, abs( vP.z + 17.5 ) ) * step( 35.0, vP.x ) * step( vP.x, 72.0 ) * step( 0.08, fract( vP.x / 1.2 ) );
  diffuseColor.rgb *= ( 0.8 + 0.34 * pHash( roll, bit ) ) * ( 1.0 - 0.45 * lap ) * mix( 1.0, 0.72, smoothstep( 0.42, 0.72, s1.a ) ) * ( 0.82 + 0.36 * s2.b );
  diffuseColor.rgb *= ( 1.0 - 0.3 * smoothstep( 4.4, 2.6, pool ) ) * ( 1.0 + 0.3 * smoothstep( 0.5, 0.0, abs( pool - 4.6 ) ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.135, 0.14 ) * ( 0.8 + 0.4 * s2.b ), 0.75 * patch1 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.42, 0.42, 0.4 ) * ( 0.8 + 0.4 * s1.a ), 0.6 * pads );
  oR = mix( 0.9, 0.12, uWet * smoothstep( 4.4, 3.4, pool ) );
} else if ( fin == 8.0 ) {
  // A sectional door: ribs pressed in, a deeper joint between sections.
  float f = fq.y / 0.12, fade = smoothstep( 0.6, 0.15, f ), w = fract( vP.y / 0.12 ), joint = pLine( pNear( vP.y - 0.06, 0.6 ), 0.006, fq.y );
  float slope = ( smoothstep( 0.0, 0.18, w ) - smoothstep( 0.18, 0.36, w ) ) - ( smoothstep( 0.5, 0.68, w ) - smoothstep( 0.68, 0.86, w ) );
  diffuseColor.rgb *= ( 1.0 - 0.6 * joint ) * ( 1.0 + 0.13 * slope * fade ) * ( 0.94 + 0.1 * s1.a ) * mix( 1.0, 0.82, smoothstep( 0.55, 0.8, s2.a ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.72, 0.69, 0.63 ), smoothstep( 1.0, 0.0, vP.y - ( vP.z < - 60.0 ? 1.2 : 0.0 ) ) * ( 0.3 + 0.6 * s1.a ) );
  oB.y = 0.5 * slope * fade; oR = 0.5; oM = 0.1;
} else if ( fin == 9.0 ) {
  oM = 0.15; oR = 0.42 + 0.3 * s1.a; diffuseColor.rgb *= 0.86 + 0.28 * s1.a;
} else if ( fin == 10.0 ) {
  oR = 0.88; diffuseColor.rgb *= 0.8 + 0.7 * s1.a + 0.5 * smoothstep( 0.55, 0.8, s2.a );
} else if ( fin == 11.0 ) {
  // Paint that carts and trailers have been at: rubbed pale in places, black marks at bumper height, dirt at the foot.
  float hit = smoothstep( 0.64, 0.74, s2.a ) * smoothstep( 0.1, 0.35, vP.y ) * smoothstep( 1.0, 0.7, vP.y );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.045, 0.04, 0.04 ), 0.6 * hit );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.42, 0.36, 0.34 ), 0.3 * smoothstep( 0.6, 0.78, s1.a ) );
  diffuseColor.rgb *= 1.0 - 0.45 * smoothstep( 0.3, 0.0, vP.y - 0.03 );
  oR = 0.42 + 0.3 * s2.a; oE = diffuseColor.rgb * ( 0.05 * day + ( vP.z > 2.0 ? 0.24 - 0.17 * vQ.z : 0.0 ) * uNight );
} else if ( fin == 12.0 ) {
  pdSnow = 0.0;
  vec2 c = fract( q / 0.06 ) - 0.5; float d = length( c ), fade = smoothstep( 0.03, 0.008, max( fq.x, fq.y ) ), cap = smoothstep( 0.3, 0.22, d ) * fade;
  diffuseColor.rgb *= ( 0.78 + 0.3 * cap ) * ( 0.75 + 0.4 * s1.a ); oB.xz = c * 1.6 * smoothstep( 0.1, 0.2, d ) * cap; oR = 0.8;
} else if ( fin == 13.0 ) {
  float f = ( flatOn ? fq.y : fq.y ) / 0.11, fade = smoothstep( 0.7, 0.2, f ), w = fract( q.y / 0.11 );
  float dark = smoothstep( 0.55, 0.75, w ) * ( 1.0 - smoothstep( 0.96, 1.0, w ) );
  diffuseColor.rgb *= mix( 0.78, mix( 1.04, 0.22, dark ), fade ) * ( 0.88 + 0.2 * s1.a ); oB.y = - 0.35 * ( 1.0 - dark ) * fade; oR = 0.55; oM = 0.2;
} else if ( fin == 14.0 ) {
  // The road sign's plastic faces, a row of tubes behind them: brighter down each tube, dull at the ends, a little road dirt.
  float z = vP.z - ${(PD.ZF - ROAD_SIGN.z).toFixed(1)};
  diffuseColor.rgb *= 0.93 + 0.1 * s1.a;
  oR = 0.24; oE = diffuseColor.rgb * ( 0.12 * day + uNight * ( 0.72 + 0.16 * cos( z * 10.5 ) ) * smoothstep( 3.1, 2.3, abs( z ) ) );
} else if ( fin == 15.0 ) {
  // Painted steel out in the weather: chalky, chipped, rust creeping up from the bolts.
  float chip = smoothstep( 0.66, 0.74, s2.a ) * smoothstep( 1.5, 0.75, vP.y );
  diffuseColor.rgb *= 0.86 + 0.3 * s1.a;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.17, 0.075, 0.035 ) * ( 0.6 + 0.8 * s1.a ), 0.75 * chip );
  oR = 0.5 + 0.2 * s1.a;
} else {
  diffuseColor.rgb *= 0.9 + 0.2 * s1.a;
  // The canopy's underside has its own lights thrown back at it off the walk.
  if ( vQ.y < - 0.5 && vP.z > 1.5 ) oE = diffuseColor.rgb * mix( 0.1, 0.34, uNight );
}
// Snow on the ledges, as it is seen from the ground: a ragged white edge over the front of every cap.
if ( uSnowAt.x > 0.06 && ! flatOn && vQ.y > - 0.3 && ( fin == 9.0 && vP.y > 5.2 || fin == 1.0 && lum < 0.35 ) ) {
  float cap = vP.y > 8.1 ? 8.71 : vP.y > 7.0 ? 8.05 : vP.y > 5.6 ? 6.85 : vP.y > 4.6 ? 5.51 : 4.42, down = cap - vP.y;
  float lip = min( 1.0, 1.6 * uSnowAt.x ) * ( 0.04 + 0.12 * s2.a + 0.05 * s1.a ) * float( cap != 5.51 || vP.z < - 62.0 );
  float on = smoothstep( 0.0, max( 0.012, fq.y ), lip - down ) * float( fin == 1.0 || abs( vP.z ) < 0.7 || vP.z < - 61.0 || vP.x < 0.1 || vP.x > 81.9 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78, 0.81, 0.87 ), on ); oE *= 1.0 - 0.9 * on; oR = mix( oR, 0.75, on ); oM *= 1.0 - on;
}
`;

/** Block, laid by position: 0.4 x 0.2 m in running bond, 2.4 m a repeat; no two blocks quite the same grey however far it runs. */
const BLOCK_F = /* glsl */ `#include <color_fragment>
diffuseColor.a = 1.0;
float oR = 0.93, oM = 0.0; vec3 oE = vec3( 0.0 ), oB = vec3( 0.0 );
bool side = abs( vQ.x ) > 0.5, own = vColor.a > 0.9;
vec2 q = side ? vP.zy : vP.xy, fq = max( fwidth( q ), vec2( 1e-4 ) );
// Every block is another block's picture (the sheet has 72), so no stretch of wall is like the next.
float row = floor( q.y / 0.2 ), col = floor( q.x / 0.4 + 0.5 * mod( row, 2.0 ) ), one = pHash( col, row );
vec4 t = textureGrad( uBlock, q / 2.4 + vec2( floor( one * 6.0 ), floor( fract( one * 37.0 ) * 6.0 ) ) / 6.0, dFdx( q ) / 2.4, dFdy( q ) / 2.4 );
vec4 s1 = texture2D( uSheet, q * 0.047 );
#ifdef LITE
vec4 s2 = s1.aaaa;
#else
vec4 s2 = texture2D( uSheet, vec2( q.x * 0.31, q.y * 0.019 ) );
#endif
float top = own ? ${PD.SH.toFixed(1)} : vColor.a > 0.6 ? 7.9 : 5.4;
diffuseColor.rgb *= t.r * ( 1.0 + 0.13 * ( one - 0.5 ) * smoothstep( 0.22, 0.05, fq.x ) ) * ( 0.93 + 0.15 * s1.a );
if ( own ) {
  // Two places painted over, by somebody with nearly the right grey.
  vec2 p = vQ.z > 0.5 ? ( q - vec2( 54.6, 1.35 ) ) / vec2( 1.7, 0.85 ) : vQ.z < - 0.5 ? ( q - vec2( 31.0, 1.5 ) ) / vec2( 1.5, 1.0 ) : vec2( 9.0 );
  float over = smoothstep( 1.03, 0.97, max( abs( p.x ), abs( p.y ) ) + 0.05 * ( s2.a - 0.5 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.52, 0.53, 0.5 ) * ( 0.35 + 0.65 * t.r ), 0.8 * over );
  // The stripe, rolled on by hand: it goes into the joints and is thin on the high spots.
  float s = smoothstep( 0.0, 1.0, ( 0.175 - abs( vP.y - 2.525 ) ) / max( fq.y, 0.004 ) + 0.5 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.43, 0.017, 0.022 ) * ( 0.5 + 0.55 * t.r ) * ( 0.9 + 0.2 * s1.a ), s * ( 0.97 - 0.3 * smoothstep( 0.62, 0.8, s2.a ) ) );
}
// A soft joint every eight metres, wet marks down from the coping, splashed dirt along the foot.
diffuseColor.rgb *= 1.0 - 0.5 * pLine( pNear( q.x - 3.0, 8.0 ), 0.006, fq.x );
float down = top - vP.y, reach = 0.5 + 5.0 * s1.a * s1.a;
float run = smoothstep( 0.45, 0.72, s2.a ) * smoothstep( reach, 0.0, down );
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.68, 0.68, 0.65 ), run ) * ( 1.0 - 0.3 * smoothstep( 0.42, 0.1, down ) );
float foot = smoothstep( 0.35 + 0.9 * s2.a, 0.0, vP.y );
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.7, 0.66, 0.58 ), foot );
if ( uSnowAt.x > 0.06 ) {
  // Snow blown against the foot of the wall.
  float on = smoothstep( 0.0, max( 0.03, fq.y ), min( 1.0, 1.5 * uSnowAt.x ) * ( 0.02 + 0.5 * s1.a * s1.a + 0.12 * s2.a ) - vP.y );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.74, 0.77, 0.83 ), on );
}
#ifndef LITE
{ vec2 b = ( t.gb - 0.5 ) * 1.5 * smoothstep( 0.05, 0.008, max( fq.x, fq.y ) ); oB = side ? vec3( 0.0, b.y, b.x ) : vec3( b.x, b.y, 0.0 ); }
#endif
// Night: what the wall lamps throw down the block.
if ( uNight > 0.01 && ( own || vQ.z < - 0.5 ) && vColor.a < 0.6 == ( vP.z < - 63.0 ) ) {
  float per = own ? 12.0 : 6.0, dx = side ? vP.z + 4.0 : own ? vP.x - 4.0 : vP.x - 59.0, dy = ( own ? 5.05 : 4.8 ) - vP.y;
  oE = diffuseColor.rgb * wallWash( pNear( dx, per ), dy, uNight );
}
`;

export interface OutU { uSheet: { value: THREE.Texture }; uNight: { value: number }; uWet: { value: number }; uHalo: { value: THREE.Texture }; uBlock: { value: THREE.Texture } }

/** The painted, poured and galvanised parts ('out': pd_ext, pd_dock), or the block walls ('block': pd_cmu). */
export function outside(kind: 'out' | 'block', m: THREE.MeshStandardMaterial, u: OutU, lite: boolean): THREE.MeshStandardMaterial {
  // (SNOW_SCALE: snowCover.ts asks it how much snow a pixel keeps.)
  m.defines = { ...(m.defines ?? {}), ...(lite ? { LITE: '' } : {}), ...(kind === 'out' ? { SNOW_SCALE: 'pdSnow' } : {}) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSheet: u.uSheet, uNight: u.uNight, uWet: u.uWet, uSnowAt: SNOW_U }, kind === 'out' ? { uHalo: u.uHalo } : { uBlock: u.uBlock });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', HEAD_V).replace('#include <begin_vertex>', BODY_V);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', HEAD_F + (kind === 'out' ? '\nuniform sampler2D uHalo;' : '\nuniform sampler2D uBlock;'))
      .replace('#include <color_fragment>', kind === 'out' ? OUT_F : BLOCK_F)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = oR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = oM;')
      .replace('#include <normal_fragment_maps>', NORMAL_F)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += oE;');
  };
  m.customProgramCacheKey = () => 'pd-' + kind + (lite ? '-lite' : '');
  return m;
}

/**
 * Shop glass: something straight on, a mirror along it. What it throws back is laid over what is behind it, not mixed in:
 * the sky from the town's own reflection picture, and below it a line of trees and the dark of the lot, by direction only.
 */
export function shopGlass(u: OutU): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x1d2a2b, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSheet = u.uSheet; sh.uniforms.uNight = u.uNight;
    sh.fragmentShader = 'uniform sampler2D uSheet; uniform float uNight;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
{ vec3 pV = normalize( vViewPosition ), pR = ( vec4( reflect( - pV, normal ), 0.0 ) * viewMatrix ).xyz;
  float c = clamp( dot( pV, normal ), 0.0, 1.0 ), f = pow( 1.0 - c, 4.0 ), e = pR.y / max( length( pR.xz ), 1e-3 ), az = pR.x / max( abs( pR.z ), 0.05 );
  float tall = 0.05 + 0.2 * pow( texture2D( uSheet, vec2( az * 0.17, 0.31 ) ).a, 2.0 ) + 0.02 * texture2D( uSheet, vec2( az * 0.9, 0.7 ) ).a;
  float w = max( fwidth( e ), 0.004 ), sky = smoothstep( tall - w - 0.012, tall + w + 0.012, e ), lot = smoothstep( w, - w, e );
  // Two panes, two faces each: several times one surface's share, straight on.
  vec3 back = ( reflectedLight.directSpecular + reflectedLight.indirectSpecular ) * mix( 5.5, 1.1, f ) * mix( mix( vec3( 0.36, 0.39, 0.32 ), vec3( 0.5, 0.49, 0.48 ), lot ), vec3( 1.0 ), sky );
  float a = clamp( opacity - 0.1 * uNight + 0.62 * f, 0.0, 0.95 );
  outgoingLight = back / a + diffuseColor.rgb * 0.2; diffuseColor.a = a; }
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'pd-glass';
  return m;
}

/** Hand the thread back between slices of a long job. */
const rest = (): Promise<void> => new Promise((r) => setTimeout(r));

/**
 * One 2.4 m square of split-face block, 512 x 512: R how light, G B which way it leans, A nothing. Made a slice at a time
 * (about 3 ms each) while the models load.
 */
export async function blockSheet(n = 512): Promise<THREE.DataTexture> {
  const px = 2.4 / n, H = new Float32Array(n * n), tone = new Float32Array(n * n);
  let seed = 41; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Smooth noise that meets itself at the edges, at three grains.
  const grids = [32, 96, 256].map((g) => ({ g, v: Float32Array.from({ length: g * g }, rnd) }));
  const noise = (k: number, x: number, y: number): number => {
    const { g, v } = grids[k], u = x / n * g, w = y / n * g, i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j, i1 = (i + 1) % g, j1 = (j + 1) % g;
    const s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
    return (v[j * g + i] * (1 - s) + v[j * g + i1] * s) * (1 - t) + (v[j1 * g + i] * (1 - s) + v[j1 * g + i1] * s) * t;
  };
  const per = Array.from({ length: 12 * 6 }, () => [0.93 + 0.1 * rnd(), rnd() - 0.5, rnd() - 0.5]);
  for (let y = 0; y < n; y++) {
    const my = y * px, row = Math.min(11, Math.floor(my / 0.2)), v = my - row * 0.2;
    for (let x = 0; x < n; x++) {
      const mx = (x * px + (row % 2) * 0.2) % 2.4, col = Math.min(5, Math.floor(mx / 0.4)), u = mx - col * 0.4, b = per[row * 6 + col];
      const edge = Math.min(u, 0.4 - u, v, 0.2 - v), face = Math.min(1, Math.max(0, (edge - 0.004) / 0.012));
      const rough = noise(0, x, y) * 0.55 + noise(1, x, y) * 0.3 + noise(2, x, y) * 0.15;
      // The split face stands 6 mm proud, broken and tilted; the joint is raked back.
      H[y * n + x] = face * (0.006 + 0.011 * (rough - 0.5) + 0.02 * (b[1] * (u - 0.2) + b[2] * (v - 0.1)));
      tone[y * n + x] = face < 0.5 ? 0.7 + 0.08 * noise(2, x, y) : b[0] * (0.8 + 0.3 * rough);
    }
    if (y % 24 === 23) await rest();
  }
  const out = new Uint8Array(n * n * 4), at = (x: number, y: number): number => H[((y + n) % n) * n + (x + n) % n];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const gx = (at(x + 1, y) - at(x - 1, y)) / (2 * px), gy = (at(x, y + 1) - at(x, y - 1)) / (2 * px), l = 1 / Math.hypot(gx, gy, 1), o = (y * n + x) * 4;
      // A little of the light from above goes into the grey itself: most of these walls stand in the shade, where a lean alone shows nothing.
      out[o] = Math.max(0, Math.min(255, 255 * tone[y * n + x] * (1 - 0.22 * Math.max(-1, Math.min(1, gy * 1.6)))));
      out[o + 1] = 127.5 - 127.5 * gx * l; out[o + 2] = 127.5 - 127.5 * gy * l; out[o + 3] = 255;
    }
    if (y % 48 === 47) await rest();
  }
  const t = new THREE.DataTexture(out, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** The shape of the letters over the doors, gone soft: the shade they lay on the band by day, their light on it by night. */
export function halo(ext: THREE.BufferGeometry): THREE.CanvasTexture {
  const big = document.createElement('canvas'), w = big.width = 512, h = big.height = 88, c = big.getContext('2d')!;
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.beginPath();
  const p = ext.getAttribute('position'), q = ext.getAttribute('color'), nr = ext.getAttribute('normal'), ix = ext.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const k = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)];
    if (Math.round(q.getW(k[0]) * 16) !== 2 || nr.getZ(k[0]) < 0.9) continue;
    k.forEach((v, j) => { const x = p.getX(v) / PD.SEW * w, y = h - (p.getY(v) - 4.45) / 3.97 * h; if (j) c.lineTo(x, y); else c.moveTo(x, y); });
    c.closePath();
  }
  c.fill();
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 22;
  const d = cv.getContext('2d')!; d.fillStyle = '#000'; d.fillRect(0, 0, 128, 22); d.imageSmoothingQuality = 'high';
  // Laid on itself a few times, each a step aside: soft on every browser, blur filter or not.
  let n = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { if (i * i + j * j > 5) continue; d.globalAlpha = 1 / ++n; d.drawImage(big, i * 1.1, j * 1.1, 128, 22); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

// ── The small words: one sheet, drawn here, for the front, the doors, the dock and the lot ─────────────────────
const HEAD = "'Big Shoulders Display', Impact, sans-serif", SANS = "'Barlow Semi Condensed', Arial, sans-serif";
const SHEET_W = 1024, SHEET_H = 512;
/** Sheet square (px) -> a place on the store: middle x, y, z, height in metres, the way it faces in quarter turns (0 the lot, 1 west, 2 the back, 3 east), and how much it is lit (0..1). */
type Sign = [px: number, py: number, w: number, h: number, x: number, y: number, z: number, tall: number, turn: number, lit: number];
const FRONT = PD.SBZ + 1.4, PANE = PD.SBZ - 0.044, DOCK = -PD.SD - 2.6;
const SIGNS: Sign[] = [
  [0, 0, 1024, 108, PD.SEW / 2, 4.145, FRONT + 0.006, 0.42, 0, 1],
  [0, 112, 200, 250, 7.35, 1.52, PANE, 0.62, 0, 1], [0, 112, 200, 250, 15.65, 1.52, PANE, 0.62, 0, 1],
  [208, 112, 240, 56, 5.0, 2.72, PANE, 0.2, 0, 1], [208, 172, 240, 56, 18.0, 2.72, PANE, 0.2, 0, 1],
  [456, 112, 120, 156, 9.05, 1.62, PANE, 0.3, 0, 1], [584, 112, 120, 156, 9.32, 1.56, PANE, 0.3, 0, 1], [712, 112, 156, 120, 20.2, 1.6, PANE, 0.24, 0, 1],
  [208, 236, 80, 100, 56.65, 3.3, DOCK - 0.012, 0.55, 2, 0], [292, 236, 80, 100, 62.65, 3.3, DOCK - 0.012, 0.55, 2, 0], [376, 236, 80, 100, 68.65, 3.3, DOCK - 0.012, 0.55, 2, 0],
  [876, 112, 148, 100, 77.75, 2.85, DOCK - 0.012, 0.3, 2, 0], [876, 216, 148, 60, 61.5, 1.66, 0.038, 0.12, 0, 0],
];
{ // Out in the lot: the road sign's two sides, both sides of each corral's sign, a letter on every lamp (a row each).
  const rx = PD.XE - ROAD_SIGN.x, rz = PD.ZF - ROAD_SIGN.z;
  for (const s of [1, -1]) {
    SIGNS.push([0, 0, 1024, 108, rx + s * 0.312, 6.74, rz, 0.44, 2 - s, 1], [s > 0 ? 0 : 512, 368, 508, 140, rx + s * 0.25, 5.04, rz, 1.3, 2 - s, 1]);
    for (const q of CORRALS) SIGNS.push([456, 280, 120, 80, PD.XE - q.x + q.open * (s > 0 ? 2.936 : 2.959), 1.84, PD.ZF - q.z, 0.6, 2 + s * q.open, 0.1]);
    LOT_LAMPS.forEach(([x, z], i) => SIGNS.push([584 + 44 * Math.floor(i / 2), 280, 40, 40, PD.XE - x, 3.1, PD.ZF - z + s * 0.1, 0.46, 1 - s, 0.1]));
  }
}

function drawWords(c: CanvasRenderingContext2D): void {
  const say = (s: string, x: number, y: number, size: number, font: string, weight: number, col: string, max = 1e9, align: CanvasTextAlign = 'center') => {
    c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y, max);
  };
  // Clear parts are clear white, not clear black, or every letter would have a dark edge.
  c.clearRect(0, 0, SHEET_W, SHEET_H); c.fillStyle = 'rgba(255,255,255,0.004)'; c.fillRect(0, 0, SHEET_W, SHEET_H);
  c.save(); c.translate(512, 58); c.scale(1.12, 1); say('SURPLUS & SALVAGE', 0, 0, 104, HEAD, 900, '#fbfaf6', 900); c.restore();
  const V = '#f4f4f0';
  say('HOURS', 100, 136, 40, HEAD, 900, V); c.fillStyle = V; c.fillRect(14, 160, 172, 3);
  [['Days', 'Open'], ['Nights', 'Open'], ['Holidays', 'We tried']].forEach(([a, b], i) => { say(a, 16, 186 + i * 30, 25, SANS, 600, V, 110, 'left'); say(b, 184, 186 + i * 30, 25, SANS, 600, V, 70, 'right'); });
  c.fillRect(14, 266, 172, 2);
  ['No shirt, no shoes,', 'see aisle 13', 'Carts stay in the lot'].forEach((s, i) => say(s, 100, 288 + i * 25, 21, SANS, 500, V, 180));
  say('COME IN', 328, 141, 50, HEAD, 900, V, 230); say('EXIT ONLY', 328, 201, 50, HEAD, 900, V, 230);
  const paper = (x: number, y: number, w: number, h: number, tint: string, lines: [string, number, number, string?][]) => {
    c.fillStyle = tint; c.fillRect(x, y, w, h); c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(x, y + h * 0.5, w, 1);
    c.fillStyle = 'rgba(235,228,200,0.75)'; c.fillRect(x + w / 2 - 14, y, 28, 9);
    for (const [s, at, size, col] of lines) say(s, x + w / 2, y + at, size, SANS, 600, col ?? '#232323', w - 12);
  };
  paper(456, 112, 120, 156, '#f3f1ea', [['HELP', 34, 34, '#a8202a'], ['WANTED', 64, 34, '#a8202a'], ['Must lift 50 lbs', 98, 17], ['Must put it', 116, 17], ['back down', 134, 17]]);
  paper(584, 112, 120, 156, '#f2e9a4', [['LOST', 30, 32], ['Left glove', 62, 20], ['FOUND', 94, 32], ['Right glove', 126, 20]]);
  paper(712, 112, 156, 120, '#f3f1ea', [['ALL SALES', 32, 30], ['ARE FINAL', 60, 30], ['So was the last one', 94, 17]]);
  for (let i = 0; i < 3; i++) { c.fillStyle = '#f1f0ea'; c.fillRect(208 + i * 84, 236, 80, 100); say(String(i + 1), 248 + i * 84, 290, 96, HEAD, 900, '#22252a'); }
  const plate = (x: number, y: number, w: number, h: number, bg: string, lines: [string, number, number][]) => { c.fillStyle = bg; c.fillRect(x, y, w, h); c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 2; c.strokeRect(x + 4, y + 4, w - 8, h - 8); for (const [s, at, size] of lines) say(s, x + w / 2, y + at, size, SANS, 600, '#f6f4ee', w - 18); };
  plate(876, 112, 148, 100, '#1f3f74', [['RECEIVING', 32, 28], ['Ring once.', 60, 20], ['We heard you.', 80, 20]]);
  plate(876, 216, 148, 60, '#2a2d30', [['STAFF ONLY', 31, 26]]);
  c.fillStyle = '#eceae2'; c.fillRect(456, 280, 120, 80); c.fillStyle = '#b3222a'; c.fillRect(456, 280, 120, 6); c.fillRect(456, 354, 120, 6);
  say('CARTS', 516, 308, 38, HEAD, 900, '#b3222a', 108); say('GO HERE', 516, 338, 26, HEAD, 900, '#2a2b2d', 108);
  ['A', 'B', 'C', 'D'].forEach((s, i) => { c.fillStyle = '#1f3f74'; c.fillRect(584 + i * 44, 280, 40, 40); say(s, 604 + i * 44, 302, 36, HEAD, 900, '#f4f2ea'); });
  // The message board: loose letters standing on their tracks, put up by hand, so never quite evenly spaced.
  [['NEW STUFF EVERY DAY', "PRICES YOU WON'T REGRET"], ['WE BOUGHT TOO MANY', 'COME GET YOURS']].forEach((lines, b) => {
    const x0 = b * 512, r = (n: number): number => { const v = Math.sin(n * 91.7 + b * 13) * 4375.5; return v - Math.floor(v); };
    c.fillStyle = 'rgba(90,88,80,0.35)'; for (const y of [370, 434, 442, 506]) c.fillRect(x0, y, 508, 2);
    lines.forEach((s, l) => {
      c.font = `900 58px ${HEAD}`; const gap = 3, k = Math.min(1, 484 / (c.measureText(s).width + gap * s.length));
      let x = x0 + 254 - k * (c.measureText(s).width + gap * s.length) / 2;
      [...s].forEach((ch, i) => {
        const w = c.measureText(ch).width; c.save(); c.translate(x + k * w / 2 + 1.6 * (r(i + l * 40) - 0.5), 404 + l * 72); c.scale(k, 1);
        say(ch, 0, 0, 58, HEAD, 900, '#1b1c1e'); c.restore(); x += k * (w + gap);
      });
    });
  });
}

/** Every small sign outside, in one draw. night() lights the ones that have a lamp behind them. */
export function words(anisotropy: number): { mesh: THREE.Mesh; night: (n: number) => void } {
  const cv = document.createElement('canvas'); cv.width = SHEET_W; cv.height = SHEET_H;
  const c = cv.getContext('2d')!; drawWords(c);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy;
  // (The sheet is drawn at once with whatever letters are there, and again when the game's own have come.)
  void Promise.all([document.fonts.load(`900 40px ${HEAD}`), document.fonts.load(`600 20px ${SANS}`), document.fonts.load(`500 20px ${SANS}`)]).then(() => { drawWords(c); t.needsUpdate = true; }, () => { /* as it is */ });
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [], glow: number[] = [];
  for (const [px, py, w, h, x, y, z, tall, turn, lit] of SIGNS) {
    const a = turn * Math.PI / 2, wide = tall * w / h / 2, dx = wide * Math.cos(a), dz = -wide * Math.sin(a), i = pos.length / 3;
    pos.push(x - dx, y - tall / 2, z - dz, x + dx, y - tall / 2, z + dz, x + dx, y + tall / 2, z + dz, x - dx, y + tall / 2, z - dz);
    const u0 = px / SHEET_W, u1 = (px + w) / SHEET_W, v1 = 1 - py / SHEET_H, v0 = 1 - (py + h) / SHEET_H;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let k = 0; k < 4; k++) { nor.push(Math.sin(a), 0, Math.cos(a)); glow.push(lit); }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aLit', new THREE.Float32BufferAttribute(glow, 1)); g.setIndex(idx);
  const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.16, roughness: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLit;');
  };
  m.customProgramCacheKey = () => 'pd-words';
  const mesh = new THREE.Mesh(g, m); mesh.name = 'pardons-words'; mesh.renderOrder = 3; mesh.receiveShadow = true;
  return { mesh, night: (n) => { m.emissiveIntensity = 0.16 + 0.75 * n; } };
}

/** What the materials above read, before the block sheet and the letters' shape are ready. */
export const outUniforms = (night: { value: number }, wet: { value: number }): OutU => {
  const px = new THREE.DataTexture(new Uint8Array([220, 128, 128, 255]), 1, 1); px.needsUpdate = true;
  const none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); none.needsUpdate = true;
  return { uSheet: URB.tex, uNight: night, uWet: wet, uHalo: { value: none }, uBlock: { value: px } };
};
