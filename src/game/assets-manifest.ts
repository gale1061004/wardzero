/**
 * Explicit runtime media manifest for Ward Zero: Silence.
 * Every URL is populated directly from `assets.lock.json` after `sync-assets.mjs`
 * registered the project's Highest-Quality GLB models, custom AI horror audio,
 * and sharing artwork under stable `/manus-storage/public/game/sha256/...` addresses.
 *
 * Partitioned into staged loading segments:
 * - `boot`: favicon + core UI/ambience cues needed to open the title screen cleanly
 * - `firstPlay`: character models (rigged & animated) + core horror SFX + BGM
 * - `props`: hospital prop models (generators, gurneys, vision terminal, escape ambulance)
 */
export type AssetStage = 'boot' | 'firstPlay' | 'props'

export const ASSET_MANIFEST = {
  share: {
    favicon: '/manus-storage/public/game/sha256/cf391f256246841ff355683465ed1a10571f1ca0199dd93aebce0ab7db2f770a.png',
    og: '/manus-storage/public/game/sha256/ff9df4d155fc100ef429554cee8470f927a45b5f49a85b84b69490b1f031a96a.png',
  },
  audio: {
    bgm: '/manus-storage/public/game/sha256/d426102ab24174f2647424c76da1db5b359563d1e3f8f0272d60f260f61b97d1.mp3',
    ambience: '/manus-storage/public/game/sha256/855e09d02ed250f25f6e60acb666a3c820867b903dc453e4de71d5aa0ed6685b.mp3',
    ui: '/manus-storage/public/game/sha256/216372b167158cfa81efd29ae7f4b03e4747c5dd4c49c79ab3c8a49b2507793a.mp3',
    flashlight: '/manus-storage/public/game/sha256/300277b74b918f7a803953182911217d2e4bf472313fda6e4776f0b49dbd8715.mp3',
    footsteps_wet: '/manus-storage/public/game/sha256/3445d666a78d6861247d6f0058a9262948dbdc9543e3c8ea529b1fcc0dbf1840.mp3',
    monster_breath: '/manus-storage/public/game/sha256/c02b671dd1fa7d39a50ec51628aa8f217f609198e5b2d348aea36c3eaebb09be.mp3',
    door_handle: '/manus-storage/public/game/sha256/13c55fde0ba1ef2c951996a2cb0d70857b7a8004361a466e17736af251fe9b42.mp3',
    jumpscare: '/manus-storage/public/game/sha256/d22bf6628bc2b541b34bff68ee1b71c0230a7bcabf91e0c181cfbc517ffe0244.mp3',
    bisect_gore: '/manus-storage/public/game/sha256/e064ed229e05771019d6c4126536ecdfbba8c20773fac5b714cef439de25bc80.mp3',
    monster_melt: '/manus-storage/public/game/sha256/9f22ae0c67b8d5ece0cc1fbb266fca5cde11b8cc757705cf26120e0c2d43601d.mp3',
    car_escape: '/manus-storage/public/game/sha256/acc6aee4fd1a2bf281e4556d361e500784c04da389264b30883e356e24036a24.mp3',
    generator: '/manus-storage/public/game/sha256/e9236fd263dffe8276f9a07f031c01b95fa5b8bf769de7d9647e25f05484b578.mp3',
  },
  models: {
    stalker: '/manus-storage/public/game/sha256/6ca743e5c3350f30d5d57e76b710e01d107ba4701e16c581c3de9bb55b8bbc32.glb',
    survivor: '/manus-storage/public/game/sha256/35c3e21f72b96d99c07c6426e748e8b810105426eb79532e4d875f1ff69010fd.glb',
    generator: '/manus-storage/public/game/sha256/91893d597ba6bcd164a121c86793c2b090a18de5d9df07c73b99b8b808f3e4d3.glb',
    escape_van: '/manus-storage/public/game/sha256/fc83c17ea74ad78b7eac0d40a7d122fcaa816aa553415658aa8f813032f5a8cd.glb',
    vision_device: '/manus-storage/public/game/sha256/08baf3ffbc8bfd31306cf38dd2d1f9290e52717a98533758ebe62626dab62065.glb',
    hospital_bed: '/manus-storage/public/game/sha256/aba586b88f0487923f73924462b1c691e5e1005664756d345208d94fe8a041d1.glb',
  },
} as const

export type AudioCueKey = keyof typeof ASSET_MANIFEST.audio
export type ModelKey = keyof typeof ASSET_MANIFEST.models
