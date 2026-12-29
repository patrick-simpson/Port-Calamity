// Vegetation as files, and the materials all of it shares.
//
// tools/blender/flora.py writes public/models/flora2.glb and five pictures beside it (that
// file's header is the contract). A tree is stored as what is unique about it: its wood at two
// levels of detail and a point per branch tip. This module
//   * joins the colour and coverage pictures into the atlas (kept apart on disk so the colour
//     under a transparent texel survives compression and the mip chain);
//   * assembles each kind that is actually planted: every tip gets its template (a twig and
//     three or four bent cards of leaves rendered from leaf geometry), and the leaves get
//     normals that are part the card's own and part the crown's, so a crown shades as a volume
//     and a card still catches the light its own way;
//   * builds the material: alpha-tested cards with alpha-to-coverage, alpha that thickens with
//     the mip level so a crown does not thin out and sparkle at distance, a normal map (bark
//     from its height field, leaves from the fold of each leaf), and light through the leaves
//     when the sun is behind them;
//   * owns TreeField, which draws every tree from three things: the full model near the camera,
//     the middle model out to shadow range, and beyond that ONE instanced mesh of impostors
//     (one card turned to the camera, and a cap for an eye above) for every kind at once. Where two
//     levels meet both are drawn for a few meters and dithered against each other in the
//     shader, from the true distance, so nothing pops and nothing waits on the CPU. The middle
//     model is also the only shadow caster: near trees stay in its mesh, thrown off screen in
//     the colour pass and drawn in the shadow pass, which costs a tenth of casting the full model.
//
// In winter a tree that drops its leaves is its wood alone, and its twigs are a second mesh over the same buffers: blended,
// not cut out. A twig is a pixel wide or less from across a street, and two samples a pixel can only show it, half show it or
// lose it, which sparkles as you drive by; the picture's own mip levels, blended, are smooth at any size.
//
// Nothing here runs on the `low` preset: phones keep the shapes ground.ts draws.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { putChanged } from '../core/util';
import { flip, sendRange } from '../core/flip';
import { assets } from '../core/assets';
import { loadKtx, ktxUrl } from '../core/ktx';
import type { StandIn } from './liveTrees';

export type Rect4 = readonly [number, number, number, number];
const AW = 2048, AH = 1536, Q = 256, FAR_PX = 2048;
const cell = (c: number, r: number, pad = 5): Rect4 => [(c * Q + pad) / AW, (r * Q + pad) / AH, ((c + 1) * Q - pad) / AW, ((r + 1) * Q - pad) / AH];
/** Atlas cells, as u0, v0, u1, v1 with v running DOWN the picture. Stalks grow from v1. Must match flora.py. */
export const CELL = {
  shrub: cell(7, 2), hedge: cell(3, 3), ivy: cell(4, 3), fern: cell(5, 3), reed: cell(6, 3), fallen: cell(7, 3),
  grass: cell(0, 4), dune: cell(1, 4), flowers: cell(2, 4), bedwarm: cell(3, 4), bedcool: cell(4, 4),
} as const;
/** v above this (the top third of the picture) is bark. */
const BARK_V = (2 * Q) / AH;

// ── Pictures ─────────────────────────────────────────────────────────────────

function blank(r: number, g: number, b: number, a: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

interface Pix { w: number; h: number; d: Uint8ClampedArray }

async function pixels(url: string): Promise<Pix | null> {
  const blob = await assets.blob(url);
  // The dev server answers a missing file with the index page.
  if (!blob || !blob.type.startsWith('image')) return null;
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const cv = document.createElement('canvas');
  // Read the size first: a closed bitmap reports 0 by 0, and a 0 by 0 texture samples as opaque black.
  const w = bmp.width, h = bmp.height;
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.drawImage(bmp, 0, 0);
  const d = cx.getImageData(0, 0, w, h).data;
  bmp.close();
  if (!w || !h || d.length !== w * h * 4) return null;
  return { w, h, d };
}

function picture(p: Pix, alpha: Pix | null, srgb: boolean): THREE.DataTexture {
  const out = new Uint8Array(p.d.length);
  out.set(p.d);
  if (alpha) for (let i = 3; i < out.length; i += 4) out[i] = alpha.d[i - 3];
  const t = new THREE.DataTexture(out, p.w, p.h, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Until the pictures arrive every card is fully transparent, so nothing half-made is ever drawn.
const TEX = {
  map: blank(120, 130, 100, 0, true) as THREE.Texture, nrm: blank(128, 128, 255, 255, false) as THREE.Texture,
  far: blank(120, 130, 100, 0, true) as THREE.Texture, farMask: blank(0, 0, 0, 255, false) as THREE.Texture,
};

// ── The material ─────────────────────────────────────────────────────────────

type FloraMat = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
const made: { m: FloraMat; far: boolean; twig: boolean; matt: boolean }[] = [];
export const FAR_GAIN = { value: 0.6 };
/**
 * The season on the deciduous trees (src/world/season.ts; the sky sets it). value.x: 0..1 autumn colours on the leaves;
 * value.y: 0..1 bare (winter: the leaves are not drawn). nearLeafy: deciduous trees drawn as full models near the
 * camera at the last refill (the falling leaves in fx/snow.ts show where there are some).
 */
export const treeSeason = { u: { value: new THREE.Vector2(0, 0) }, nearLeafy: 0 };
/** Kinds that turn and drop their leaves. */
const DECIDUOUS = /^(plane|maple|oak|cherry|birch|sugarmaple|redoak|elm)\d*$/;
/** Added to an impostor's cell number for a deciduous kind (the shader takes it off again). */
const DEC_CELL = 1000;
/** x: seconds of wind so far (stands still while the game does), y: how hard it blows, 0.4 a fair day to 1.6 a storm. The sky moves it on. */
export const floraWind = { value: new THREE.Vector2(0, 0.4) };
/** The atlas cell with a bare spray in it (flora.py `twig`): what a deciduous leaf card shows in winter. */
const TWIG = 'vec2( 3.0, 5.0 )';
/** After the water, the road's paint and the light pools, which write no depth and would be painted over a twig in front of them. */
const TWIG_ORDER = 3.5;
/** Leaves are read this much softer than a pixel: at one to one every leaf edge glints as the eye moves. */
const LEAF_SOFT = 2, TWIG_SOFT = 1.6;
/** How far two levels of detail melt into each other, in metres: short, because the melting itself shows as a stipple. */
const BAND_N = 3, BAND_M = 5;
const NO_FADE = new THREE.Vector4(-2, -1, 1e8, 2e8);

/**
 * A flora material. `fade` is the distance band it is drawn in (starts to appear, fully there,
 * starts to go, gone), measured from the camera to the instance's foot. `far` makes it the
 * impostor's: the card is built in the vertex shader from the instance's cell and size. `twig`: the bare
 * sprays of winter (with `far`, a whole bare tree), blended.
 */
function makeMaterial(fade: THREE.Vector4, far: boolean, dec = false, cover = false, twig = false): FloraMat {
  // Leaves, bark and grass are matt, so they are lit the cheap way: no shine, no reflections. Twigs lie over one another by the dozen;
  // dark as they are, they do without snow and shadow too. (The far cards keep the full model of light: FAR_GAIN is measured with it.)
  const matt = twig || !far;
  const m: FloraMat = matt ? new THREE.MeshLambertMaterial({ map: far ? TEX.far : TEX.map, vertexColors: !far, side: THREE.DoubleSide, alphaTest: twig ? 0 : 0.36, fog: true }) : new THREE.MeshStandardMaterial({
    map: far ? TEX.far : TEX.map, vertexColors: !far, side: THREE.DoubleSide, alphaTest: far ? 0.4 : 0.36, roughness: 0.75, metalness: 0,
    envMapIntensity: 0.2, fog: true,
  });
  if (!far && !twig) { m.normalMap = TEX.nrm; m.normalScale.set(1, 1); }
  if (twig) { m.transparent = true; m.depthWrite = false; m.forceSinglePass = true; m.userData.noSnow = true; } else m.alphaToCoverage = true;
  const farMask = { get value(): THREE.Texture { return TEX.farMask; } };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFade = { value: fade };
    sh.uniforms.uFarMask = farMask;
    sh.uniforms.uFarGain = FAR_GAIN;
    sh.uniforms.uSeason = treeSeason.u;
    sh.uniforms.uWind = floraWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uFade; varying float vTreeH; varying float vDec; uniform vec2 uSeason, uWind;
        ${far ? 'attribute vec4 aImp; attribute float aFade; attribute float aKind; varying vec3 vView2; flat varying float vCapOff;' : 'attribute float leaf, aTip;'}${cover ? ' attribute float aSink;' : ''}${twig ? ' varying float vTwigK;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          {
            vec4 foot = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
            float dc = distance( foot.xz, cameraPosition.xz );
            ${far ? `float fin = smoothstep( aFade - ${BAND_M.toFixed(1)}, aFade, dc ), fout = 1.0;` : 'float fin = smoothstep( uFade.x, uFade.y, dc ), fout = 1.0 - smoothstep( uFade.z, uFade.w, dc );'}
            vTreeH = fract( sin( dot( floor( foot.xz ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
            // Out of its band: off the screen, so it costs no pixels (the shadow pass has its own shader and still draws it).
            // Inside a band a tree changes level one spray at a time, each at its own distance (aTip): never a stipple, and
            // no fragment has to ask. The wood of both levels stands through the whole band; they lie on one another.
            // (Twigs are blended, so they simply fade.)
            if ( fin * fout <= ${far || twig ? '0.0' : 'aTip'} ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
            ${twig ? 'vTwigK = fin * fout;' : ''}
          }
        #else
          vTreeH = 0.5; ${twig ? 'vTwigK = 1.0;' : ''}
        #endif
        vDec = ${far ? `step( ${(DEC_CELL - 0.5).toFixed(1)}, aImp.x )` : dec ? '1.0' : '0.0'};`);
    if (far) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          {
            // Two side views a kind in a 128 x 256 cell, sixteen cells a row; the views from above are below them.
            float cellIx = mod( aImp.x, ${DEC_CELL.toFixed(1)} );
            impAt = cameraPosition - ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
            float steep = impAt.y / max( length( impAt ), 1.0 );
            impD = normalize( ( transpose( mat3( instanceMatrix ) ) * vec3( impAt.x, 0.0, impAt.z ) ).xz + 1e-5 );
            vec2 px;
            vView2 = vec3( 0.0 );
            if ( aKind > 1.5 ) px = vec2( mod( cellIx, 16.0 ) * 128.0 + 64.0 + position.x * 60.0, 1536.0 + floor( cellIx / 16.0 ) * 128.0 + 64.0 + position.z * 60.0 );
            else {
              // The one card turns to face the camera and shows whichever side view is nearer that way, melting into the
              // other over a few degrees half way round, so a tree never flips as you drive past it.
              float w = smoothstep( -0.16, 0.16, abs( impD.x ) - abs( impD.y ) ), v = floor( w + 0.5 );
              vec2 a = vec2( position.x * ( impD.y < 0.0 ? -60.0 : 60.0 ), 0.0 ), b = vec2( position.x * ( impD.x < 0.0 ? -60.0 : 60.0 ), 1.0 );
              vec2 one = v > 0.5 ? b : a, two = v > 0.5 ? a : b;
              float y = floor( cellIx * 2.0 / 16.0 ) * 256.0 + 252.0 - position.y * 248.0;
              px = vec2( mod( cellIx * 2.0 + one.y, 16.0 ) * 128.0 + 64.0 + one.x, y );
              vView2 = vec3( vec2( mod( cellIx * 2.0 + two.y, 16.0 ) * 128.0 + 64.0 + two.x, y ) / ${FAR_PX.toFixed(1)}, v > 0.5 ? 1.0 - w : w );
            }
            vMapUv = px / ${FAR_PX.toFixed(1)};
            // The view from above only for an eye that is above: from the street it was a thin line across the crown.
            vCapOff = aKind > 1.5 ? 1.0 - smoothstep( 0.3, 0.5, steep ) : 0.0;
          }`)
        .replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>
          vec3 impAt; vec2 impD;`)
        // The card is lit as the round crown it stands for: its edges turn away from the eye, its top toward the sky.
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = aKind > 1.5 ? vec3( 0.0, 1.0, 0.0 )
          : normalize( vec3( impD.y, 0.0, - impD.x ) * position.x * 0.95 + vec3( 0.0, position.y * 1.5 - 0.5, 0.0 ) + vec3( impD.x, 0.0, impD.y ) * 0.5 );`)
        .replace('#include <begin_vertex>', `vec3 transformed = aKind > 1.5 ? vec3( position.x * aImp.y, aImp.w, position.z * aImp.y )
          : vec3( impD.y * position.x * aImp.y, position.y * aImp.z, - impD.x * position.x * aImp.y );
          if ( vCapOff > 0.99 ) transformed = vec3( 0.0 );`);
    } else {
      sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          ${twig ? '// Nothing shades a twig deep in a crown that has no leaves.\n vColor.xyz = mix( vec3( 1.0 ), color.xyz, 0.35 );' : 'if ( leaf < 0.75 ) vColor.xyz = color.xyz;'}
        #endif`)
        // A light wind in the leaves: a slow lean that crosses the town as one, and each spray's own quicker flutter.
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
          if ( leaf > 0.2 ) {
            vec2 wq = instanceMatrix[ 3 ].xz + transformed.xz;
            float ph = dot( wq, vec2( 0.11, 0.07 ) ) - uWind.x * 0.9, fl = uWind.x * 3.1 + dot( transformed, vec3( 2.1, 1.7, 2.6 ) ) + wq.x;
            float amp = uWind.y * leaf * smoothstep( 0.2, 3.5, transformed.y );
            transformed.x += amp * ( 0.06 * sin( ph ) + 0.022 * sin( fl ) );
            transformed.z += amp * ( 0.04 * sin( ph * 1.3 + 1.0 ) + 0.02 * cos( fl * 0.9 ) );
            transformed.y += amp * 0.015 * sin( fl * 1.17 );
          }
          #endif
          ${cover ? `// Rough grass goes down into the lawn with distance: a tuft a few pixels high is only a pale speck that flickers.
          transformed.y -= aSink * smoothstep( 26.0, 46.0, distance( transformed.xz, cameraPosition.xz ) );` : ''}`);
      if (cover) sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        {
          // Winter: the flowers and fallen leaves are under the snow; what stands up through it is straw. A card lies inside one
          // cell of the picture, so all its corners go together and it costs no pixels.
          vec2 cc = floor( uv * vec2( 8.0, 6.0 ) );
          if ( uSeason.y > 0.5 && ( cc.y < 3.5 ? cc.x > 6.5 : cc.x > 1.5 ) ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        }`);
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vTreeH; ${twig ? 'varying float vTwigK;' : ''} varying float vDec; ${far ? 'varying vec3 vView2; flat varying float vCapOff;' : ''} uniform sampler2D uFarMask; uniform float uFarGain; uniform vec2 uSeason;
        float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }`)
      .replace('#include <map_fragment>', `
        ${far ? 'if ( vCapOff > 0.0 && ign( gl_FragCoord.xy ) < vCapOff ) discard;' : ''}
        ${far ? `vec4 far1 = texture2D( map, vMapUv ), farM = texture2D( uFarMask, vMapUv );
        if ( vView2.z > 0.004 ) {
          vec2 gx = dFdx( vMapUv ), gy = dFdy( vMapUv );
          far1 = mix( far1, textureGrad( map, vView2.xy, gx, gy ), vView2.z ); farM = mix( farM, textureGrad( uFarMask, vView2.xy, gx, gy ), vView2.z );
        }
        float isLeaf = farM.g;
        ${twig ? `// Bare: the outline of the same tree without its leaves, in the colour of twigs.
        // Twigs too fine to draw one by one at this range are a haze: paler where fewer of them cross.
        far1 = vec4( mix( far1.rgb, mix( vec3( 0.46, 0.41, 0.39 ), vec3( 0.2, 0.17, 0.15 ), smoothstep( 0.35, 0.95, farM.b ) ), isLeaf ), farM.b ); isLeaf = 0.0;` : ''}
        diffuseColor *= far1;` : `float isLeaf = step( ${BARK_V.toFixed(4)}, vMapUv.y );
        vec2 floraUv = vMapUv;
        ${cover ? `
        ` : ''}
        ${twig ? `// A leaf card shows a bare spray of the same size instead.
        if ( isLeaf > 0.5 ) floraUv = ( ${TWIG} + fract( vMapUv * vec2( 8.0, 6.0 ) ) ) / vec2( 8.0, 6.0 );` : ''}
        float soft = ${twig ? TWIG_SOFT.toFixed(2) : cover ? 'uSeason.y < 0.5 && floor( vMapUv.y * 6.0 ) == 4.0 && vMapUv.x > 0.25 && vMapUv.x < 0.625 ? 2.6 : 1.0' : `isLeaf > 0.5 ? ${LEAF_SOFT.toFixed(2)} : 1.0`};
        diffuseColor *= textureGrad( map, floraUv, dFdx( vMapUv ) * soft, dFdy( vMapUv ) * soft );`}
        ${twig ? `if ( diffuseColor.a < 0.02 ) discard;
        diffuseColor.a = min( 1.0, diffuseColor.a * ${far ? '1.0' : '1.15'} ) * vTwigK;` : `
        {
          // A leaf's alpha averages away as the mip level climbs; give it back, or far crowns go thin and sparkle.
          vec2 tx = vMapUv * ${far ? `vec2( ${FAR_PX.toFixed(1)} )` : `vec2( ${AW.toFixed(1)}, ${AH.toFixed(1)} )`};
          vec2 ddx = dFdx( tx ), ddy = dFdy( tx );
          float lod = max( 0.0, 0.5 * log2( max( dot( ddx, ddx ), dot( ddy, ddy ) ) ) );
          diffuseColor.a *= 1.0 + 0.25 * lod;
        }`}
        ${far || cover ? '' : '// Right in front of the eye a spray is a black shape that hides the street: it gives way.\n if ( isLeaf > 0.5 && vFogDepth < 4.0 && ign( gl_FragCoord.xy ) > smoothstep( 2.6, 4.0, vFogDepth ) ) discard;'}
        ${twig && !far ? 'if ( isLeaf > 0.5 ) { diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.165, 0.14 ), 0.5 ); isLeaf = 0.0; }' : ''}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        ${cover ? `if ( uSeason.y > 0.5 ) diffuseColor.rgb = vec3( 0.62, 0.47, 0.27 ) * ( 0.25 + 1.5 * dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
        // Blades and stalks take the drier green of the lawn (materials.ts); petals are left alone.
        else diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.4, 0.96, 1.32 ), smoothstep( 0.05, 0.35, ( diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) ) / max( diffuseColor.g, 0.01 ) ) );` : ''}
        if ( vDec > 0.5 && isLeaf > 0.5 ) {
          // Autumn: each tree its own red, orange or yellow, kept at the leaf texture's light and shade.
          if ( uSeason.x > 0.0 ) {
            float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
            float hh = fract( vTreeH + lum * 1.7 );
            vec3 fall = vTreeH < 0.34 ? mix( vec3( 0.6, 0.05, 0.02 ), vec3( 0.75, 0.16, 0.03 ), hh )
              : vTreeH < 0.72 ? mix( vec3( 0.85, 0.3, 0.03 ), vec3( 0.8, 0.12, 0.02 ), hh * 0.6 )
              : mix( vec3( 0.88, 0.62, 0.06 ), vec3( 0.8, 0.42, 0.04 ), hh * 0.5 );
            diffuseColor.rgb = mix( diffuseColor.rgb, fall * clamp( lum * 3.0, 0.25, 1.2 ), uSeason.x );
          }
        }
        ${twig || cover ? '' : `{
          // Green leaves as the eye meets them: paler, and less of a pure green, than the picture was painted.
          float lg = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( lg ) * vec3( 1.06, 1.04, 0.72 ), diffuseColor.rgb, 0.68 ) * 1.36, isLeaf * ( 1.0 - uSeason.x * step( 0.5, vDec ) )
            * smoothstep( -0.05, 0.1, ( diffuseColor.g - diffuseColor.r ) / max( diffuseColor.g, 0.01 ) ) );   // blossom and copper leaves keep their own colour
        }`}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( 0.94, 0.7, isLeaf );`)
      // Leaves are matte from across a park: with the sun low behind it a whole crown's top went pale with its glint.
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        { float glint = ${far || cover || twig ? '0.12' : 'mix( 1.0, 0.45, isLeaf )'}; material.specularColor *= glint; material.specularF90 *= glint; }`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/float faceDirection = [^;]+;/, 'float faceDirection = 1.0;'))
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(/vNormalMapUv/g, 'floraUv'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          {
            // Light through the leaves: strongest looking toward the sun, and on the side of the crown turned from it.
            vec3 sunDir = directionalLights[ 0 ].direction;
            float back = pow( max( dot( geometryViewDir, - sunDir ), 0.0 ), 3.0 );
            float thru = back * ( 0.3 + 0.7 * max( - dot( normal, sunDir ), 0.0 ) );
            reflectedLight.directDiffuse += directionalLights[ 0 ].color * diffuseColor.rgb * vec3( 1.0, 1.0, 0.42 ) * ( RECIPROCAL_PI * 1.5 * thru * isLeaf );
          }
        #endif`);
    // Snow lies along the tops of twigs and needles; it does not bury a crown (snowCover.ts reads this per pixel).
    sh.fragmentShader = (cover ? '#define SNOW_SCALE 0.0\n' : twig ? '' : '#define SNOW_SCALE ( 0.74 - 0.40 * step( 0.5, uSeason.y ) * step( 0.5, vDec ) )\n') + sh.fragmentShader;
    if (far) {
      // Only the leaves take the tree's tint; the mask's green channel says which texels they are.
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          diffuseColor.rgb *= mix( vec3( 1.0 ), vColor, isLeaf );
        #endif
        // A card has no crown in front of it to shade it, so it comes out lighter than the model it stands for: the
        // difference, measured where the two are dithered together.
        diffuseColor.rgb *= uFarGain;`);
    }
  };
  m.customProgramCacheKey = () => (far ? 'flora-far' : cover ? 'flora-cover' : dec ? 'flora-dec' : 'flora') + (twig ? '-bare' : '');
  made.push({ m, far, twig, matt });
  return m;
}

/** The shadow of the bare sprays (three's own shadow material knows only the leafy cells). */
let bareShadow: THREE.MeshDepthMaterial | null = null;
function twigShadow(): THREE.MeshDepthMaterial {
  if (bareShadow) return bareShadow;
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: TEX.map, alphaTest: 0.36, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 floraUv = vMapUv.y > ${BARK_V.toFixed(4)} ? ( ${TWIG} + fract( vMapUv * vec2( 8.0, 6.0 ) ) ) / vec2( 8.0, 6.0 ) : vMapUv;
      // One plain read, at the size of the shadow map's own texels: sharper cannot show, and the twigs' shadows cost more than the twigs.
      if ( textureLod( map, floraUv, 3.0 ).a < 0.22 ) discard;`);   // (here, as three copies the drawn material's own alphaTest over this one's: 0)
  };
  m.customProgramCacheKey = () => 'flora-bare-shadow';
  return (bareShadow = m);
}

let shared: FloraMat | null = null;

/** The plain flora material (ground cover uses it). Vertex colours on; an instance colour tints the leaves and leaves the bark alone. */
export function floraMaterial(): FloraMat {
  if (!shared) {
    shared = makeMaterial(NO_FADE, false, false, true);
    void loadPictures();
  }
  return shared;
}

/** Every flora material reflects the same sky. */
export function floraEnv(env: THREE.Texture | null): void {
  for (const v of made) if (!v.matt && v.m.envMap !== env) v.m.envMap = env;
}

let picturesAsked: Promise<boolean> | null = null;

function loadPictures(): Promise<boolean> {
  if (picturesAsked) return picturesAsked;
  picturesAsked = (async () => {
    try {
      if (await compressedPictures()) return true;
      const [col, mask, nrm, far, farMask] = await Promise.all(
        FLORA_PICTURES.map((n) => pixels(`models/${n}.webp`)));
      if (!col || !mask || col.w !== mask.w || col.h !== mask.h) return false;
      TEX.map = picture(col, mask, true);
      if (nrm) TEX.nrm = picture(nrm, null, false);
      if (far && farMask && far.w === farMask.w) { TEX.far = picture(far, farMask, true); TEX.farMask = picture(farMask, null, false); }
      for (const v of made) {
        v.m.map = v.far ? TEX.far : TEX.map;
        if (!v.far && !v.twig) v.m.normalMap = TEX.nrm;
      }
      if (bareShadow) bareShadow.map = TEX.map;
      return true;
    } catch (e) {
      console.warn('the flora pictures did not load', e);
      return false;
    }
  })();
  return picturesAsked;
}

/**
 * The production build's .ktx2 copies (tools/assets: the atlas and the far cards carry their masks as alpha, joined
 * offline the way picture() joins them): kept compressed on the card, about a quarter of the video memory, no pixel
 * copying here. False (nothing changed) when there are none or one fails; the caller then joins the .webp files.
 */
async function compressedPictures(): Promise<boolean> {
  if (!KTX_FLORA()) return false;
  const o = (srgb: boolean) => ({ srgb, flip: false, anisotropy: 4 });
  const [map, nrm, far, farMask] = await Promise.all([loadKtx('models/flora_atlas.webp', o(true)), loadKtx('models/flora_nrm.webp', o(false)),
    loadKtx('models/flora_far.webp', o(true)), loadKtx('models/flora_far_mask.webp', o(false))]);
  if (!map || !nrm || !far || !farMask) { for (const t of [map, nrm, far, farMask]) t?.dispose(); return false; }
  for (const t of [map, nrm, far, farMask]) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; }
  TEX.map = map; TEX.nrm = nrm; TEX.far = far; TEX.farMask = farMask;
  for (const v of made) {
    v.m.map = v.far ? TEX.far : TEX.map;
    if (!v.far && !v.twig) v.m.normalMap = TEX.nrm;
  }
  if (bareShadow) bareShadow.map = TEX.map;
  return true;
}
/** Every flora picture the game reads has a .ktx2 in this build (and they are on). */
const KTX_FLORA = (): boolean => ['flora_atlas', 'flora_nrm', 'flora_far', 'flora_far_mask'].every((n) => ktxUrl(`models/${n}.webp`) !== `models/${n}.webp`);

// ── The file ─────────────────────────────────────────────────────────────────

/** Plain arrays: 3 position, 3 normal, 2 uv, 4 colour (r, g, b, leaf) a vertex. */
interface Raw { n: number; p: Float32Array; nr: Float32Array; uv: Float32Array; c: Float32Array; idx: Uint32Array }
interface KindInfo { cell: number; hw?: number; h?: number; cb?: number; yc?: number; ms: number; mk: number; /** Only the first so many tips grow from a branch; the rest close the crown with leaves and hang in the air without. */ wt?: number }
export interface FloraFile {
  wood: Map<string, Raw>;
  /** Per kind, ten numbers a tip: where, which way, scale, roll, occlusion, template. */
  tips: Map<string, Float32Array>;
  tpl: Raw[][];
  kinds: Record<string, KindInfo>;
  /** How many variants there are of each base name (`oak` -> 3). */
  variants: Map<string, number>;
}

function raw(mesh: THREE.Mesh): Raw | null {
  const g = mesh.geometry, p = g.getAttribute('position'), nm = g.getAttribute('normal'), uv = g.getAttribute('uv'), c = g.getAttribute('color');
  if (!p || !uv || !g.index) return null;
  const n = p.count, out: Raw = { n, p: new Float32Array(n * 3), nr: new Float32Array(n * 3), uv: new Float32Array(n * 2), c: new Float32Array(n * 4), idx: Uint32Array.from(g.index.array) };
  const t = mesh.position, s = mesh.scale;
  for (let i = 0; i < n; i++) {
    // getX undoes the normalisation the exporter packs everything in; the node carries the box the positions were packed into.
    out.p[i * 3] = p.getX(i) * s.x + t.x; out.p[i * 3 + 1] = p.getY(i) * s.y + t.y; out.p[i * 3 + 2] = p.getZ(i) * s.z + t.z;
    if (nm) { out.nr[i * 3] = nm.getX(i); out.nr[i * 3 + 1] = nm.getY(i); out.nr[i * 3 + 2] = nm.getZ(i); } else out.nr[i * 3 + 1] = 1;
    out.uv[i * 2] = uv.getX(i); out.uv[i * 2 + 1] = uv.getY(i);
    out.c[i * 4] = c ? c.getX(i) : 1; out.c[i * 4 + 1] = c ? c.getY(i) : 1; out.c[i * 4 + 2] = c ? c.getZ(i) : 1; out.c[i * 4 + 3] = c && c.itemSize > 3 ? c.getW(i) : 0;
  }
  return out;
}

const FLORA_PICTURES = ['flora_atlas', 'flora_mask', 'flora_nrm', 'flora_far', 'flora_far_mask'] as const;
/** What loadFlora asks for, for the download queue. */
export const FLORA_FILES: readonly string[] = ['models/flora2.glb',
  // With the .ktx2 copies the atlas carries its mask, so flora_mask is not fetched.
  ...FLORA_PICTURES.filter((n) => !(n === 'flora_mask' && KTX_FLORA())).map((n) => `models/${n}.webp`)];

/** The models and their pictures. Null if anything is missing or broken; never throws, never logs an error. `calmly`: during play, a few milliseconds of work a frame. */
export async function loadFlora(calmly = false): Promise<FloraFile | null> {
  try {
    const [buf, pics] = await Promise.all([assets.bytes('models/flora2.glb'), loadPictures()]);
    if (!buf || !pics) return null;
    // "glTF". The dev server answers a missing file with the index page.
    if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) return null;
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const extras = (gltf.asset as { extras?: { kinds?: Record<string, KindInfo> } }).extras;
    if (!extras?.kinds) return null;
    const file: FloraFile = { wood: new Map(), tips: new Map(), tpl: [], kinds: extras.kinds, variants: new Map() };
    const all: THREE.Object3D[] = [];
    gltf.scene.traverse((o) => { all.push(o); });
    let t0 = performance.now();
    for (const o of all) {
      if (calmly && performance.now() - t0 > 3) { await new Promise((r) => setTimeout(r, 25)); t0 = performance.now(); }
      const pts = o as THREE.Points, mesh = o as THREE.Mesh;
      if (pts.isPoints) {
        const g = pts.geometry, p = g.getAttribute('position'), d = g.getAttribute('normal'), c = g.getAttribute('_tip') ?? g.getAttribute('color'); // '_tip' since Dec 7; 'color' in a flora2.glb a browser cached from before
        if (!p || !d || !c) continue;
        const a = new Float32Array(p.count * 10);
        for (let i = 0; i < p.count; i++) a.set([p.getX(i), p.getY(i), p.getZ(i), d.getX(i), d.getY(i), d.getZ(i), c.getX(i), c.getY(i), c.getZ(i), c.getW(i)], i * 10);
        file.tips.set(o.name.replace(/_t$/, ''), a);
        g.dispose();
      } else if (mesh.isMesh) {
        const r = raw(mesh);
        mesh.geometry.dispose();
        if (!r) continue;
        const t = /^tpl(\d+)_L(\d)$/.exec(o.name);
        if (t) (file.tpl[+t[1]] ??= [])[+t[2]] = r;
        else file.wood.set(o.name, r);
      }
    }
    for (const k of Object.keys(file.kinds)) {
      const b = k.replace(/\d+$/, '');
      file.variants.set(b, (file.variants.get(b) ?? 0) + 1);
    }
    return file.wood.size ? file : null;
  } catch (e) {
    console.warn('models/flora2.glb did not load; keeping the simple trees', e);
    return null;
  }
}

/** Which piece of a template each index belongs to: its twig (near model only), then its cards in order. */
function comps(t: Raw): Uint8Array {
  const out = new Uint8Array(t.idx.length);
  for (let k = 0, hi = -1, part = -1; k < t.idx.length; k += 3) {
    const a = t.idx[k], b = t.idx[k + 1], c = t.idx[k + 2];
    if (Math.min(a, b, c) > hi) part++;
    hi = Math.max(hi, a, b, c);
    out[k] = out[k + 1] = out[k + 2] = part;
  }
  return out;
}

/** One kind at one level of detail, whole: its wood, and its template set at every tip. flora.py's expand() is the same sum. */
function assemble(file: FloraFile, kind: string, lod: 0 | 1, dec: boolean): { full: THREE.BufferGeometry; wood: number; twigs: THREE.BufferGeometry | null; /** The first so many of twigs' indices: one card of every other spray, enough for the shadow. */ thrown: number } | null {
  const wood = file.wood.get(`${kind}_w${lod}`), tips = file.tips.get(kind), info = file.kinds[kind];
  if (!wood || !info) return null;
  const step = lod ? info.ms : 1, scale = lod ? info.mk : 1, nt = tips ? tips.length / 10 : 0;
  let nv = wood.n, ni = wood.idx.length;
  for (let i = 0; i < nt; i += step) { const t = file.tpl[tips![i * 10 + 9] | 0]?.[lod]; if (t) { nv += t.n; ni += t.idx.length; } }
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 3), uv = new Uint16Array(nv * 2), col = new Uint8Array(nv * 3), leaf = new Uint8Array(nv), tipH = new Uint8Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const put = (v: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, r: number, g: number, b: number, lf: number): void => {
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    const l = Math.hypot(nx, ny, nz) || 1;
    nor[v * 3] = Math.round((nx / l) * 127); nor[v * 3 + 1] = Math.round((ny / l) * 127); nor[v * 3 + 2] = Math.round((nz / l) * 127);
    uv[v * 2] = Math.round(u * 65535); uv[v * 2 + 1] = Math.round(w * 65535);
    col[v * 3] = Math.min(255, r * 255); col[v * 3 + 1] = Math.min(255, g * 255); col[v * 3 + 2] = Math.min(255, b * 255);
    leaf[v] = lf * 255;
  };
  for (let i = 0; i < wood.n; i++) {
    put(i, wood.p[i * 3], wood.p[i * 3 + 1], wood.p[i * 3 + 2], wood.nr[i * 3], wood.nr[i * 3 + 1], wood.nr[i * 3 + 2], wood.uv[i * 2], wood.uv[i * 2 + 1], wood.c[i * 4], wood.c[i * 4 + 1], wood.c[i * 4 + 2], wood.c[i * 4 + 3]);
  }
  idx.set(wood.idx, 0);
  let v0 = wood.n, i0 = wood.idx.length;
  const bare: number[] = [], bare2: number[] = [];
  if (tips && nt) {
    // The crown, as the box its tips fill: a leaf's normal leans out from the middle of it.
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = 0; i < nt; i++) {
      const x = tips[i * 10], y = tips[i * 10 + 1], z = tips[i * 10 + 2];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const rx = Math.max(0.4, (x1 - x0) / 2), ry = Math.max(0.4, (y1 - y0) / 2), rz = Math.max(0.4, (z1 - z0) / 2);
    const palm = /^(palm|date)/.test(kind);
    for (let i = 0; i < nt; i += step) {
      const o = i * 10, t = file.tpl[tips[o + 9] | 0]?.[lod];
      if (!t) continue;
      // Never 0, which is the wood's: it goes only when the whole level does.
      const when = 6 + Math.round(((i * 0.618034) % 1) * 243);
      const px = tips[o], py = tips[o + 1], pz = tips[o + 2], dx = tips[o + 3], dy = tips[o + 4], dz = tips[o + 5];
      const s = tips[o + 6] * scale, roll = tips[o + 7], ao = tips[o + 8];
      // side = d x up, or +x when the tip points straight up; up = side x d.
      let sx = -dz, sy = 0, sz = dx;
      const sl = Math.hypot(sx, sz);
      if (sl < 1e-3) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
      const ux = sy * dz - sz * dy, uy = sz * dx - sx * dz, uz = sx * dy - sy * dx;
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const ax = sx * cr + ux * sr, ay = sy * cr + uy * sr, az = sz * cr + uz * sr;
      const bx = ux * cr - sx * sr, by = uy * cr - sy * sr, bz = uz * cr - sz * sr;
      for (let k = 0; k < t.n; k++) {
        const qx = t.p[k * 3], qy = t.p[k * 3 + 1], qz = t.p[k * 3 + 2];
        const x = px + (ax * qx + dx * qy + bx * qz) * s, y = py + (ay * qx + dy * qy + by * qz) * s, z = pz + (az * qx + dz * qy + bz * qz) * s;
        const mx = t.nr[k * 3], my = t.nr[k * 3 + 1], mz = t.nr[k * 3 + 2];
        let nx = ax * mx + dx * my + bx * mz, ny = ay * mx + dy * my + by * mz, nz = az * mx + dz * my + bz * mz;
        const lf = t.c[k * 4 + 3];
        if (lf > 0.25) {
          let ox = (x - cx) / rx, oy = (y - cy) / ry + 0.35, oz = (z - cz) / rz;
          const ol = Math.hypot(ox, oy, oz) || 1;
          ox /= ol; oy /= ol; oz /= ol;
          // The card's own normal, turned to whichever side faces out of the crown (a frond: to the sky).
          const flip = (palm ? ny : nx * ox + ny * oy + nz * oz) < 0 ? -1 : 1, own = palm ? 0.8 : 0.45, crown = palm ? 0.35 : 0.8;
          nx = nx * flip * own + (palm ? 0 : ox) * crown; ny = ny * flip * own + (palm ? 1 : oy) * crown; nz = nz * flip * own + (palm ? 0 : oz) * crown;
        }
        tipH[v0 + k] = when;
        put(v0 + k, x, y, z, nx, ny, nz, t.uv[k * 2], t.uv[k * 2 + 1], t.c[k * 4] * ao, t.c[k * 4 + 1] * ao, t.c[k * 4 + 2] * ao, lf);
      }
      for (let k = 0; k < t.idx.length; k++) idx[i0 + k] = t.idx[k] + v0;
      if (dec && i < (info.wt ?? nt)) {
        // Bare: the twig and two crossing cards. With all of a leafy spray's cards a crown is a thicket (flora.py, winter()).
        const part = comps(t), other = (lod ? 1 : 2) + ((i / step) % 2);
        for (let k = 0; k < t.idx.length; k++) if (part[k] <= 1 - lod && (i / step) % 2 < 1) bare.push(t.idx[k] + v0); else if (part[k] <= 1 - lod || part[k] === other) bare2.push(t.idx[k] + v0);
      }
      v0 += t.n; i0 += t.idx.length;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.setAttribute('leaf', new THREE.BufferAttribute(leaf, 1, true));
  g.setAttribute('aTip', new THREE.BufferAttribute(tipH, 1, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  let twigs: THREE.BufferGeometry | null = null;
  const thrown = bare.length;
  if (thrown) {
    for (const i of bare2) bare.push(i);
    twigs = new THREE.BufferGeometry();
    for (const k in g.attributes) twigs.setAttribute(k, g.attributes[k]);
    twigs.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(bare) : new Uint16Array(bare), 1));
  }
  return { full: g, wood: wood.idx.length, twigs, thrown };
}

/** An upright card (the shader turns it to the camera) and one lying flat, of unit size: the impostor's shader gives them their tree. */
function impostorGeo(): THREE.BufferGeometry {
  const p: number[] = [], k: number[] = [], idx: number[] = [];
  const quad = (kind: number, v: number[][]): void => {
    const b = p.length / 3;
    for (const q of v) { p.push(q[0], q[1], q[2]); k.push(kind); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad(0, [[-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0]]);
  quad(2, [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(k, 1));
  g.setIndex(idx);
  return g;
}

// ── Drawing them ─────────────────────────────────────────────────────────────

/** Everything planted: a kind per entry (`oak`, `palmtrunk`, or one variant by name, `oak2`), 16 matrix numbers and 3 colour numbers each. */
export interface Planting { kind: string[]; m: number[]; c: number[] }

/** One level of detail of one kind. `twigs`, over the same buffers, is drawn with the wood alone (the first `wood` indices) while the tree is bare. */
interface Level { mesh: THREE.InstancedMesh; wood: number; twigs: THREE.InstancedMesh | null }
/** The far trees: one instanced card a tree, for every kind at once (the bare ones apart: they are blended). */
interface Far { mesh: THREE.InstancedMesh; imp: THREE.InstancedBufferAttribute; fade: THREE.InstancedBufferAttribute; n: number; ch: number }

interface Kind {
  /** Where each stands in the planting. */
  src: number[];
  n: number; m: Float32Array; c: Float32Array;
  near: Level; mid: Level;
  /** Impostor cell, half width, height, height of the cap; null if the kind has none and simply stops at `cut`. */
  imp: [number, number, number, number] | null;
  N: number; M: number; cut: number;
  /** The middle model stays in its mesh out to here, for its shadow. */
  cast: number;
  /** Whether the middle model throws a shadow (then it is kept even where it is not seen). */
  casts: boolean;
  /** Turns in autumn, bare in winter. */
  dec: boolean;
}

/**
 * Where the full model gives way to the middle one, that to the impostor, and how far out a tree still throws a
 * shadow; then the same for shrubs and hedges. The middle model is most of what trees cost (about 1.2 of 1.8 ms
 * in Gull Heights, a third of it the shadow pass), so it hands over to the impostor before the shadow runs out,
 * and from there to the edge of the shadow it is in the shadow pass only.
 */
const RANGE = { tree: [26, 60, 78], small: [13, 40, 46] } as const;
const PAD = 3.5;
const _p = new THREE.Vector3(), _d = new THREE.Vector3();

function upload(a: THREE.BufferAttribute, count: number): void {
  sendRange(a, count * a.itemSize);
}

export class TreeField {
  private kinds: Kind[] = [];
  private far: Far | null = null;
  private farBare: Far | null = null;
  private bare = false;
  private last = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  /** Everything it draws with. */
  readonly meshes: THREE.InstancedMesh[] = [];
  private making: Generator<void> | null;

  /** `on`: by tree, whether it is drawn at all; then the field is put together by build(), a little at a time. */
  constructor(parent: THREE.Object3D, file: FloraFile, plan: Planting, public drawDist: number, private readonly on: Uint8Array | null = null) {
    this.making = this.make(parent, file, plan);
    if (!on) this.build(Infinity);
  }

  /** Go on putting it together for about so many ms. True when it is done. */
  build(ms: number): boolean {
    const t0 = performance.now();
    while (this.making) {
      if (this.making.next().done) this.making = null;
      else if (performance.now() - t0 >= ms) return false;
    }
    return true;
  }

  /** Trees have been switched on or off: sort them again at the next update. */
  refresh(): void { this.last.x = 1e9; }
  /** Nothing of it is in the picture. */
  get idle(): boolean { return this.meshes.every((m) => !m.visible); }

  private *make(parent: THREE.Object3D, file: FloraFile, plan: Planting): Generator<void> {
    // A planted `oak` is one of oak0, oak1, oak2: which one depends only on where it stands.
    const groups = new Map<string, number[]>();
    plan.kind.forEach((k, i) => {
      let name = k;
      if (!file.kinds[name]) {
        const nv = file.variants.get(k);
        if (!nv) return;
        const x = plan.m[i * 16 + 12], z = plan.m[i * 16 + 14];
        name = k + (Math.abs(Math.floor(x * 7.31 + z * 13.77)) % nv);
      }
      let g = groups.get(name);
      if (!g) groups.set(name, (g = []));
      g.push(i);
    });
    const mats = new Map<string, FloraMat>();
    const mat = (key: string, f: [number, number, number, number], dec: boolean, twig = false): FloraMat => {
      const id = key + (dec ? 'd' : '') + (twig ? 'b' : '');
      let m = mats.get(id);
      if (!m) mats.set(id, (m = makeMaterial(new THREE.Vector4(f[0], f[1], f[2], f[3]), false, dec, false, twig)));
      return m;
    };
    let farCount = 0, decCount = 0;
    for (const [name, idx] of groups) {
      const info = file.kinds[name];
      const small = /^(shrub|hedge)/.test(name);
      const [N, M, S] = small ? RANGE.small : RANGE.tree;
      const dec = DECIDUOUS.test(name);
      const g0 = assemble(file, name, 0, dec);
      yield;
      const g1 = assemble(file, name, 1, dec);
      yield;
      if (!g0 || !g1) continue;
      const n = idx.length, m = new Float32Array(n * 16), c = new Float32Array(n * 3);
      idx.forEach((src, i) => {
        for (let k = 0; k < 16; k++) m[i * 16 + k] = plan.m[src * 16 + k];
        for (let k = 0; k < 3; k++) c[i * 3 + k] = plan.c[src * 3 + k];
      });
      const imp: Kind['imp'] = info.cell >= 0 && info.hw && info.h ? [info.cell + (dec ? DEC_CELL : 0), info.hw, info.h, (info.yc ?? 0.6) * info.h] : null;
      // A hedge has no impostor: its middle model carries on to where a hedge is a line a pixel high.
      // Nor does it throw a shadow of its own: the plain core or planter it stands round throws the same one for nothing.
      const cut = imp ? M : 100, casts = !!imp;
      const tag = small ? 's' : 't';
      const mk = (g: NonNullable<typeof g0>, key: string, band: [number, number, number, number], cast: boolean): Level => {
        const mesh = new THREE.InstancedMesh(g.full, mat(key, band, dec), n);
        const mx = mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage), cl = (mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
        const twigs = g.twigs ? new THREE.InstancedMesh(g.twigs, mat(key, band, dec, true), 0) : null;
        flip.add(mx, (x) => { mesh.instanceMatrix = x as THREE.InstancedBufferAttribute; if (twigs) twigs.instanceMatrix = mesh.instanceMatrix; });
        flip.add(cl, (x) => { mesh.instanceColor = x as THREE.InstancedBufferAttribute; if (twigs) twigs.instanceColor = mesh.instanceColor; });
        if (twigs) {
          twigs.instanceMatrix = mx; twigs.instanceColor = cl;
          twigs.renderOrder = TWIG_ORDER;
          if (cast) {
            twigs.customDepthMaterial = twigShadow();
            const tg = g.twigs!, part = g.thrown;
            twigs.onBeforeShadow = () => { tg.setDrawRange(0, part); };
            twigs.onAfterShadow = () => { tg.setDrawRange(0, Infinity); };
          }
        }
        for (const m of [mesh, twigs]) {
          if (!m) continue;
          m.castShadow = cast; m.receiveShadow = m !== twigs;
          m.frustumCulled = false; m.matrixAutoUpdate = false;
          m.count = 0; m.visible = false;
          parent.add(m);
          this.meshes.push(m);
        }
        return { mesh, wood: g.wood, twigs };
      };
      const near = mk(g0, 'n' + tag, [-2, -1, N - BAND_N, N], false);
      const mid = mk(g1, 'm' + tag + (imp ? '' : 'x'), [N - BAND_N, N, cut - BAND_M, cut], casts);
      this.kinds.push({ src: idx, n, m, c, near, mid, imp, N, M, cut, cast: casts ? Math.max(cut, S) : cut, casts, dec });
      if (imp) { farCount += n; if (dec) decCount += n; }
    }
    const farMesh = (count: number, twig: boolean): Far => {
      const g = impostorGeo();
      const imp = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aImp', imp); g.setAttribute('aFade', fade);
      const mesh = new THREE.InstancedMesh(g, makeMaterial(NO_FADE, true, false, false, twig), count);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      flip.mesh(mesh, true); flip.geo(g, 'aImp'); flip.geo(g, 'aFade');
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      mesh.count = 0; mesh.visible = false;
      if (twig) mesh.renderOrder = TWIG_ORDER - 0.1;
      parent.add(mesh);
      this.meshes.push(mesh);
      return { mesh, imp, fade, n: 0, ch: 0 };
    };
    if (farCount) this.far = farMesh(farCount, false);
    if (decCount) this.farBare = farMesh(decCount, true);
  }

  /** Sort every tree into its levels for this camera. Does nothing until the camera has moved or turned enough to matter. */
  update(cam: THREE.PerspectiveCamera): void {
    if (this.making) return;
    const on = this.on;
    cam.getWorldPosition(_p); cam.getWorldDirection(_d);
    const bare = treeSeason.u.value.y > 0.5;
    if (_p.distanceToSquared(this.last) < 9 && _d.dot(this.lastDir) > 0.995 && bare === this.bare) return;
    this.bare = bare;
    this.last.copy(_p); this.lastDir.copy(_d);
    const hl = Math.hypot(_d.x, _d.z), cone = hl > 0.55;
    const fx = _d.x / (hl || 1), fz = _d.z / (hl || 1);
    // Half the horizontal view, plus the turn allowed before the next refill and the width of a crown.
    const half = Math.min(1.5, Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect) + 0.22);
    const cos2 = Math.cos(half) ** 2, F2 = this.drawDist * this.drawDist;
    // Each buffer is sent only if this refill changed it (bit 1 the matrices, 2 the colours, 4 and 8 the impostor's own).
    for (const f of [this.far, this.farBare]) if (f) f.n = f.ch = 0;
    let leafy = 0;
    for (const k of this.kinds) {
      let nn = 0, nm = 0, chN = 0, chM = 0;
      const nearM = k.near.mesh.instanceMatrix.array as Float32Array, nearC = k.near.mesh.instanceColor!.array as Float32Array;
      const midM = k.mid.mesh.instanceMatrix.array as Float32Array, midC = k.mid.mesh.instanceColor!.array as Float32Array;
      const far = bare && k.dec ? this.farBare : this.far;
      const N2 = (k.N + PAD) ** 2, O2 = Math.max(0, k.N - BAND_N - PAD) ** 2, M2 = (k.cast + PAD) ** 2, I2 = k.imp ? Math.max(0, k.M - BAND_M - PAD) ** 2 : Infinity;
      for (let i = 0; i < k.n; i++) {
        if (on && !on[k.src[i]]) continue;
        const dx = k.m[i * 16 + 12] - _p.x, dz = k.m[i * 16 + 14] - _p.z, d2 = dx * dx + dz * dz;
        if (d2 > M2 && (d2 < I2 || d2 > F2)) continue;
        // Behind the camera or off to the side (a crown's width of slack close up, where the cone is narrow).
        let seen = true;
        if (cone && d2 > 196) { const dot = dx * fx + dz * fz; seen = dot > 0 && dot * dot > cos2 * d2; }
        const mo = i * 16, co = i * 3;
        // The full model casts no shadow, so it need not be drawn unseen. The middle one does, so it must.
        if (d2 < N2 && seen) { if (putChanged(nearM, nn * 16, k.m, mo, 16)) chN |= 1; if (putChanged(nearC, nn * 3, k.c, co, 3)) chN |= 2; nn++; }
        if (d2 < M2 && (k.casts || (seen && d2 > O2))) { if (putChanged(midM, nm * 16, k.m, mo, 16)) chM |= 1; if (putChanged(midC, nm * 3, k.c, co, 3)) chM |= 2; nm++; }
        if (d2 > I2 && d2 <= F2 && seen && far && k.imp) {
          const f = far.n++, fi = far.imp.array as Float32Array, ff = far.fade.array as Float32Array;
          if (putChanged(far.mesh.instanceMatrix.array as Float32Array, f * 16, k.m, mo, 16)) far.ch |= 1;
          if (putChanged(far.mesh.instanceColor!.array as Float32Array, f * 3, k.c, co, 3)) far.ch |= 2;
          for (let j = 0; j < 4; j++) { const at = f * 4 + j, was = fi[at]; fi[at] = k.imp[j]; if (fi[at] !== was) far.ch |= 4; }
          if (ff[f] !== k.M) { ff[f] = k.M; far.ch |= 8; }
        }
      }
      if (k.dec) leafy += nn;
      for (const [lv, cnt, ch] of [[k.near, nn, chN], [k.mid, nm, chM]] as const) {
        const { mesh, twigs } = lv;
        mesh.count = cnt; mesh.visible = cnt > 0;
        mesh.geometry.setDrawRange(0, bare && k.dec ? lv.wood : Infinity);
        if (twigs) { twigs.count = cnt; twigs.visible = bare && cnt > 0; }
        if (cnt && ch & 1) upload(mesh.instanceMatrix, cnt);
        if (cnt && ch & 2) upload(mesh.instanceColor!, cnt);
      }
    }
    treeSeason.nearLeafy = leafy;
    for (const f of [this.far, this.farBare]) {
      if (!f) continue;
      f.mesh.count = f.n; f.mesh.visible = f.n > 0;
      if (!f.n) continue;
      if (f.ch & 1) upload(f.mesh.instanceMatrix, f.n);
      if (f.ch & 2) upload(f.mesh.instanceColor!, f.n);
      if (f.ch & 4) upload(f.imp, f.n);
      if (f.ch & 8) upload(f.fade, f.n);
    }
  }
}

// ── Asked for by other builders ──────────────────────────────────────────────

/** Plantings other builders ask for (places.ts runs after the ground is built). ground.ts adds them to its own when the models arrive. */
export const EXTRA: Planting = { kind: [], m: [], c: [] };
/** On Low: the college lawns' trees (dithersProps.ts), and which pieces of the simple ones each is, for the models to take their places. */
export const LAWN: Planting & { pieces: StandIn[] } = { kind: [], m: [], c: [], pieces: [] };
const _xm = new THREE.Matrix4(), _xq = new THREE.Quaternion(), _xe = new THREE.Euler(), _xs = new THREE.Vector3(), _xc = new THREE.Color();

/**
 * Ask for one model of `kind` standing at a spot. Kinds: plane, maple, oak, cherry, cypress, pine, spruce, birch,
 * sugarmaple, redoak, elm, shrub, hedge, hedgeloose, palmtrunk + palmcrown (fan palm, 8 m trunk), datetrunk +
 * datecrown (4 m trunk). A bare name picks one of its variants by position; `oak2` names one.
 */
export function plantExtra(kind: string, x: number, y: number, z: number, heading: number, scale: number, hex: number, gain = 1.2, sy = scale): void {
  _xm.compose(_p.set(x, y, z), _xq.setFromEuler(_xe.set(0, heading, 0)), _xs.set(scale, sy, scale));
  EXTRA.kind.push(kind);
  for (let i = 0; i < 16; i++) EXTRA.m.push(_xm.elements[i]);
  _xc.setHex(hex);
  EXTRA.c.push(_xc.r * gain, _xc.g * gain, _xc.b * gain);
}

/** Ground cover: crossed cards from the atlas (grass, dune grass, flowers), merged into one mesh per map region. */
export class Cover {
  private buckets = new Map<number, { p: number[]; u: number[]; c: number[]; s: number[] }>();
  constructor(private region: number) {}

  /** `blades` cards of w by h crossed at (x, y, z). Lit as the ground they stand on, darker at the root. */
  tuft(x: number, y: number, z: number, cell: Rect4, w: number, h: number, heading: number, shade = 1, blades = 2): void {
    const R = this.region, key = (Math.floor(x / R) + 64) * 256 + Math.floor(z / R) + 64;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { p: [], u: [], c: [], s: [] }));
    const lo = shade * 0.72, sink = cell === CELL.grass ? h : 0;
    for (let k = 0; k < blades; k++) {
      const a = heading + (k * Math.PI) / blades, dx = (Math.cos(a) * w) / 2, dz = (Math.sin(a) * w) / 2;
      b.p.push(x - dx, y, z - dz, x + dx, y, z + dz, x + dx, y + h, z + dz, x - dx, y + h, z - dz);
      b.u.push(cell[0], cell[3], cell[2], cell[3], cell[2], cell[1], cell[0], cell[1]);
      b.c.push(lo, lo, lo, lo, lo, lo, shade, shade, shade, shade, shade, shade);
      b.s.push(0, 0, sink, sink);
    }
  }

  /** One card lying on the ground (fallen leaves), `size` square. */
  flat(x: number, y: number, z: number, cell: Rect4, size: number, heading: number, shade = 1): void {
    const R = this.region, key = (Math.floor(x / R) + 64) * 256 + Math.floor(z / R) + 64;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { p: [], u: [], c: [], s: [] }));
    const c = (Math.cos(heading) * size) / 2, s = (Math.sin(heading) * size) / 2;
    b.p.push(x - c + s, y, z - s - c, x + c + s, y, z + s - c, x + c - s, y, z + s + c, x - c - s, y, z - s + c);
    b.u.push(cell[0], cell[3], cell[2], cell[3], cell[2], cell[1], cell[0], cell[1]);
    for (let k = 0; k < 12; k++) b.c.push(shade);
    b.s.push(0, 0, 0, 0);
  }

  build(parent: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const b of this.buckets.values()) {
      const n = b.p.length / 3, nor = new Float32Array(n * 3), idx: number[] = [];
      for (let i = 0; i < n; i++) nor[i * 3 + 1] = 1;
      for (let q = 0; q < n; q += 4) idx.push(q, q + 1, q + 2, q, q + 2, q + 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      g.setAttribute('aSink', new THREE.Float32BufferAttribute(b.s, 1));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, floraMaterial());
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      out.push(mesh);
    }
    this.buckets.clear();
    return out;
  }
}

/** The town's fuller trees on Low, brought in while the game runs (liveTrees.ts). `load` fetches that script, once the woods are planted. */
export const liveTrees: { it: import('./liveTrees').LiveTrees | null; load: (() => Promise<void>) | null; failed: boolean } = { it: null, load: null, failed: false };
