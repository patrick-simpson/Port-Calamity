import * as THREE from 'three';

/**
 * Water lying on a road, and ice, drawn on a flat disc: this eats the rim away unevenly and lets it thin out, so no two are the same
 * shape and none ends in a hard ring. The shape comes from where the disc lies, and no picture is fetched for it.
 */
export function raggedRim(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vRim;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vRim = vec3( position.xz, 0.0 );
      #ifdef USE_INSTANCING
        vRim.z = fract( dot( instanceMatrix[ 3 ].xz, vec2( 0.317, 0.713 ) ) ) * 6.28;
      #endif`);
    sh.fragmentShader = 'varying vec3 vRim;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 q = vRim.xy; float s = vRim.z;
        float n = 0.15 * sin( q.x * 2.7 + s ) * sin( q.y * 3.1 - s * 1.7 ) + 0.09 * sin( q.x * 6.3 - s * 2.3 + q.y * 2.0 ) + 0.05 * sin( q.y * 12.7 + s * 3.1 - q.x * 7.0 );
        float rim = 1.0 - smoothstep( 0.62, 0.84, length( q ) + n );
        if ( rim < 0.02 ) discard;
        diffuseColor.a *= rim;
      }`);
  };
}
