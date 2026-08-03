# 🐇 Run 3 Endless – 3D Endless Runner

Run 3 Endless is a mobile-friendly 3D endless runner game built with Three.js, Vite, and TypeScript.

The project was developed around a square tunnel where the player can run on four different surfaces and shift between them as the core gameplay mechanic.

---

## 🚀 Features

### 🎮 Gameplay
- Endless auto-running gameplay
- Four runnable tunnel surfaces: floor, left wall, right wall, and ceiling
- Surface-shift mechanic for moving across the square tunnel
- Left and right lane movement
- Jumping and air control
- Gap and fall detection
- Obstacle collisions and game-over state
- Fast restart after each run
- Distance-based score display
- Difficulty ramp that increases speed, obstacles, gaps, and forced surface shifts over time

---

### 🧱 World & Obstacles
- Chunk-based endless tunnel generation
- Curated obstacle pattern library
- Procedural gap placement
- Surface-specific route generation
- Mushroom obstacles
- Tree obstacles
- Thorn rail obstacles
- Collapsing sand tiles
- Decorative grass and flower assets
- Object pooling for chunks, obstacles, and effects

---

### ✨ Pickups & Effects
- Shield pickup for absorbing one mistake
- Slow Time pickup for easier reaction windows
- Mini Dash pickup for short speed bursts
- Pickup timers shown in the HUD
- Shield bubble visual feedback
- Foot cloud landing effects
- Rocket burst effects
- Speed line overlay during faster runs

---

### 🧭 UI & Controls
- Main menu
- Character selection
- Tutorial mode
- Pause menu
- Game settings modal
- Game-over overlay with restart and main menu actions
- Keyboard controls for desktop play
- Touch controls for mobile browsers
- Responsive full-screen canvas layout

---

### ⚙️ Settings
- Music toggle
- Sound effects toggle
- Haptics toggle
- Low, medium, and high graphics quality options
- Automatic mobile-friendly graphics defaults
- Settings saved in local storage

---

## 🧰 Tech Stack

- Three.js
- Vite
- TypeScript
- HTML / CSS
- JavaScript
- GLTF 3D assets
- Web Audio
- Browser local storage

---

## 📱 Mobile Optimization

The game is designed for mobile web browsers while still supporting desktop keyboard play.

Rendering is performance-focused with disabled shadows, disabled anti-aliasing, capped pixel ratio, pooled objects, reusable Three.js instances, and graphics quality presets for different devices.

Touch controls are supported through screen zones and swipe gestures:

- Hold left side to move left
- Hold right side to move right
- Tap center or swipe up to jump

---

## 🎯 Project Purpose

This project was developed to build a lightweight 3D endless runner prototype with a surface-shifting tunnel mechanic.

Main goals:

- Creating a replayable endless runner experience
- Building a 3D game with Three.js and TypeScript
- Implementing custom on-rails movement without a physics engine
- Designing a square tunnel with four playable surfaces
- Generating chunks, gaps, obstacles, and routes procedurally
- Practicing performance-conscious mobile web rendering
- Building clean gameplay, world, player, rendering, input, UI, and audio boundaries
- Supporting both keyboard and touch input

---

## 🕹️ Controls

### Keyboard
- `A` / `Arrow Left`: Move left
- `D` / `Arrow Right`: Move right
- `Space` / `W` / `Arrow Up`: Jump
- `R`: Restart
- `Escape`: Pause

### Touch
- Hold left third of the screen: Move left
- Hold right third of the screen: Move right
- Tap center third of the screen: Jump
- Swipe up anywhere: Jump

---

## 🛠️ Installation & Setup

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Build for production:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

---

## 📸 Screenshots
<img width="375" height="665" alt="image" src="https://github.com/user-attachments/assets/1f06be67-6a8f-44d4-ac5c-33e5f2863886" />
<img width="377" height="665" alt="image" src="https://github.com/user-attachments/assets/38501f6d-a006-4a51-8dec-e29609816234" />
<img width="376" height="667" alt="image" src="https://github.com/user-attachments/assets/77038900-90d4-40b0-a17b-939bdd2fee38" />
<img width="374" height="664" alt="image" src="https://github.com/user-attachments/assets/5c70b7d5-4369-47a5-a67d-606c37bad658" />


---

## 👤 Developer

Muhammet Emir Yılmaz  
Full Stack Developer  

LinkedIn: https://www.linkedin.com/in/emir-y/  
GitHub: https://github.com/Emiryz-162
