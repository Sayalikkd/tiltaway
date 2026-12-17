# Tiltaway

A getaway game where you choose which way is down.

Vaults are bolted to the sides of skyscrapers and the police are right behind you. Tip the city's gravity left, right or ahead: walls become road, the avenue becomes a drop, and everything without special tyres falls off the street.

Play: https://tiltaway.netlify.app

![A chase in Tiltaway](site/og.jpg)

## How it plays

- **Tilt sideways** (Q, E) to land on a building and drive up it to a vault.
- **Tilt ahead** (F) to fall down the avenue. Let go and you land on the road still carrying that speed.
- **Let go while high up** and you come down as a meteor that wrecks every cop nearby.
- Loot only counts once you **cash in**: follow the pink arrows to the hideout and drive into the pink light. Each extra vault you carry first makes all of it pay more, but get wrecked or busted and it is gone.
- From three stars, the police send black interceptors whose tyres grip any wall.
- Banked money buys engine, hull and coil upgrades that carry over between runs.

Every screen has a joystick (finger or mouse) and on-screen tilt and drift buttons. The car drives itself forward once you use the joystick; pull it down to brake. Keyboard works alongside: WASD or arrows drive, Space drifts, Esc pauses, M mutes. On a gamepad, bumpers tilt, Y tilts ahead and A drifts.

## Graphics

Lighting is physically based: sun shadows, sky reflections, rooms modelled behind every window, wet asphalt, bloom and film toning. Every surface is computed in shaders, so there are no textures to download. The Graphics button picks high, medium or low. On auto, the game starts at high on computers and medium on phones, and steps down if it runs slowly.

## Run it

The game is static: no build step, no accounts, no tracking. It uses JavaScript modules, so open it through a server:

    npx serve site

Netlify publishes the `site` folder (see `netlify.toml`).

## Files

- `site/js/city.js`: the seeded city, collision and raycasts
- `site/js/sim.js`: rules and physics, with no drawing in it. Most numbers worth tuning are here
- `site/js/view.js`: the scene, camera and effects, using Three.js
- `site/js/materials.js`: sky, haze, building, road and car surfaces
- `site/js/models.js`: cars, trees, street lamps and the safe
- `site/js/post.js`: bloom, motion blur and film toning
- `site/js/audio.js`: engine, sirens, effects and music, all synthesised
- `site/js/main.js`: input, HUD and menus
- `site/sw.js`: offline support. Raise the version in `CACHE` if you need to clear players' saved files
- `tools/playtest.mjs`: a simple driver that plays the game without graphics and reports how runs go

After changing the rules, check that the game is still playable and fair:

    node tools/playtest.mjs 16 240

## Credits

[Three.js](https://threejs.org) (MIT). Fonts: Bungee and Barlow Semi Condensed (SIL Open Font License).
