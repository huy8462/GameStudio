// @gamestudio/asset-forge: generator asset theo họ (MOD-AST-07, 09; T-0042, T-0043).
import './kit-builder.js';
import './organic.js';
import './voxel.js';

export { CREATURE_FAMILIES, CREATURE_SCHEMA, forgeCreature, type CreatureMeta } from './creature.js';
export { autoCollider, SLOT_COLORS, toDocument, type Collider } from './gltf.js';
export { buildHouse, KIT_SCHEMA, kitDefaults, type KitSpec } from './kit-builder.js';
export { buildRock, buildStump } from './organic.js';
export { bounds, MeshBuilder, triCount, type Part, type V3 } from './mesh.js';
export { PRIMITIVES, withDefaults, type PrimitiveDef } from './primitives.js';
export { getGenerator, listFamilies, registerGenerator, type Generator } from './registry.js';
export { runRecipe, semverOk, variantParams, type ForgeOptions, type ForgeResult, type Recipe } from './run-recipe.js';
export { buildVoxel, emitGrid, VoxelGrid } from './voxel.js';
