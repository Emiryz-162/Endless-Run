export const CHARACTER_MODEL_URLS = {
  rabbit: [new URL('../../public/assets/models/low_poly_rabbit.glb', import.meta.url).href],
  deer: [new URL('../../public/assets/models/low_poly_deer.glb', import.meta.url).href],
  dog: [new URL('../../public/assets/models/stylized_dog_low_poly.glb', import.meta.url).href],
} as const;

export const PICKUP_MODEL_URLS = [
  new URL('../../public/assets/models/iron_guard_shield_low_poly.glb', import.meta.url).href,
  new URL('../../public/assets/models/hourglass_low_poly.glb', import.meta.url).href,
  new URL('../../public/assets/models/low_poly_carrot.glb', import.meta.url).href,
  new URL('../../public/assets/models/low_poly_rocket_ship.glb', import.meta.url).href,
] as const;

export const OBSTACLE_MODEL_URLS = {
  mushroom: new URL('../../public/assets/models/low_poly_mushroom.glb', import.meta.url).href,
  tree: new URL('../../public/assets/models/low_poly_tree.glb', import.meta.url).href,
  thorn: new URL('../../public/assets/models/thorn_ball.glb', import.meta.url).href,
} as const;

export const DECOR_MODEL_URLS = {
  grassPack: new URL('../../public/assets/models/low_poly_grass_pack.glb', import.meta.url).href,
  flower: new URL('../../public/assets/models/flower.glb', import.meta.url).href,
  altFlower: new URL('../../public/assets/models/low_poly_flower.glb', import.meta.url).href,
} as const;

export const SKY_TEXTURE_URLS = [
  new URL('../../public/assets/sky/textures/cloud_soft_01.png', import.meta.url).href,
  new URL('../../public/assets/sky/textures/cloud_soft_02.png', import.meta.url).href,
  new URL('../../public/assets/sky/textures/cloud_soft_03.png', import.meta.url).href,
] as const;

export const FOOT_CLOUD_TEXTURE_URLS = [
  new URL('../../public/assets/effects/cloud_effect_01.png', import.meta.url).href,
  new URL('../../public/assets/effects/cloud_effect_02.png', import.meta.url).href,
  new URL('../../public/assets/effects/cloud_effect_03.png', import.meta.url).href,
] as const;

export const ROCKET_EFFECT_TEXTURE_URL = new URL('../../public/assets/effects/speed_effect.png', import.meta.url).href;
