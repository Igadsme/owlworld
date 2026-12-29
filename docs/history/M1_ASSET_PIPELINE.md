# Asset pipeline

Milestone 1 uses procedural geometry and has no runtime dependency on external assets. A future manifest should map versioned model IDs to GLTF/GLB URLs, validate loading errors, and lazy-load distant content. Cloudflare R2 or an equivalent object store can host immutable, content-hashed models and compressed textures. Procedural fallbacks should remain available.
