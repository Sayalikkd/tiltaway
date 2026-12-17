# Tiltaway

A getaway game where you choose which way is down.

Vaults are bolted to the sides of skyscrapers and the police are right behind you. Tip the city's gravity left, right or ahead: walls become road, the avenue becomes a drop, and everything without special tyres falls off the street.

Play: https://tiltaway.netlify.app

![A chase in Tiltaway](site/og.jpg)

## How it plays

- **Tilt sideways** (Q, E) to land on a building and drive up it to a vault.
- **Tilt ahead** (F) to fall down the avenue. Let go and you land on the road still carrying that speed.
- **Let go while high up** and you come down as a meteor that wrecks every cop nearby.
- Each vault you carry raises what the whole bag pays, and your heat. Reach the drop to bank it. Get wrecked or busted and the bag is gone.
- From three stars, the police send black interceptors whose tyres grip any wall.
- Banked money buys engine, hull and coil upgrades that carry over between runs.

Drive with WASD or arrows, drift with Space, pause with Esc, mute with M. Phones get on-screen controls, and gamepads work (bumpers tilt, Y tilts ahead, A drifts).

Buildings are coloured by the direction they face, so the colour under your wheels always tells you which way is down.

## Run it

The game is static: no build step, no accounts, no tracking. It uses JavaScript modules, so open it through a server:

    npx serve site

Netlify publishes the `site` folder (see `netlify.toml`).

## Files

- `site/js/city.js`: the seeded city, collision and raycasts
- `site/js/sim.js`: rules and physics, with no drawing in it. Most numbers worth tuning are here
- `site/js/view.js`: Three.js graphics and camera
- `site/js/audio.js`: engine, sirens, effects and music, all synthesised
- `site/js/main.js`: input, HUD and menus
- `site/sw.js`: offline support. Raise the version in `CACHE` if you need to clear players' saved files
- `tools/playtest.mjs`: a simple driver that plays the game without graphics and reports how runs go

After changing the rules, check that the game is still playable and fair:

    node tools/playtest.mjs 16 240

## Credits

[Three.js](https://threejs.org) (MIT). Fonts: Bungee and Barlow Semi Condensed (SIL Open Font License).
