# The logo

Drawn for this project, and under the same license as the code ([AGPL-3.0](/LICENSE)). The four `roof-*.webp` pictures are the same logo in 3D, modelled and rendered with a script in [Blender](https://www.blender.org), without anybody else's models or textures.

The icons in [apps/web/public/icons](/apps/web/public/icons) are pictures of the default look. When that changes, make them again: 192 and 512 pixels with round corners, 180 pixels without for iPhones, 512 pixels with the drawing at three quarters of its size for Android, and the bare outline in white for the status bar.

To add a roof, add its name to [the contract](/packages/contract/src/logo.ts) and its drawing to [roofs.tsx](roofs.tsx). It must keep its own shape at 48 pixels, next to all the others.
