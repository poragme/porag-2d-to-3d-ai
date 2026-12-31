# Porag 2D to 3D AI

Free online 2D image to **full 360° 3D model** converter. No sign-up.

## Screenshots

![Porag 2D to 3D AI](screenshots/desktop.png)

![3D model result](screenshots/model-360.png)

**Live site:** https://poragme.github.io/porag-2d-to-3d-ai/

## Modes

- **360° AI Model (Online)** — a real full 360° model with front, sides and
  back. Your image is sent to free AI models on Hugging Face
  ([Stable Fast 3D](https://huggingface.co/spaces/stabilityai/stable-fast-3d),
  with [Hunyuan3D-2mini](https://huggingface.co/spaces/frogleo/Image-to-3d)
  as fallback). About 30–90 seconds per model. Hugging Face's free GPU quota
  allows roughly a few models per day per connection; the page says plainly
  when the daily limit is finished.
- **AI Depth Relief (Private)** — Depth Anything runs in your browser via
  Transformers.js and builds a colored 3D relief. Image never uploaded,
  no daily limit. Front view only, not 360°.
- **Silhouette Extrude / Brightness Depth** — instant private relief modes.

## Features

- Drag & drop, file picker, or paste an image; two built-in samples
- Rotate / zoom / pan preview (mouse and touch), desktop and mobile layouts
- Download real model files: **GLB** (colors included), **OBJ**, **STL**

## Honest limits

360° generation depends on free community GPU quota on Hugging Face — it can
be busy, and the daily free limit is small. The AI invents the unseen back
side, so it may not match the real object exactly. Best results: one clear
object, plain background, whole object visible.

Static site (GitHub Pages). Three.js preview (vendored, MIT).
Part of [Porag Apps](https://porag.me), Bangladesh.
