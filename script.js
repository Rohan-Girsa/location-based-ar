var PLACES = [
  { name: "Chest 1", lat: 28.411978, lng: 77.109146 },
  { name: "Chest 2", lat: 28.412189, lng: 77.109486 },
  { name: "Chest 3", lat: 28.41236, lng: 77.109199 },
  { name: "Chest 4", lat: 28.412559, lng: 77.109104 },
  { name: "Chest 5", lat: 28.409375, lng: 77.109199 },
  { name: "Chest 6", lat: 28.437229, lng: 77.101551 },
  { name: "Chest 7", lat: 28.632479, lng: 77.086509 },
  { name: "Chest 8", lat: 28.681455, lng: 77.054366 },
  { name: "Chest 9", lat: 28.816395, lng: 84.46389 },
  { name: "Chest 10", lat: 28.436349, lng: 77.040305 },
];

var MODEL_URL = "./assets/treasure-chest/tc-2.glb";
var MODEL_SCALE = "3.5 1.8 2.3";
var MUSIC_URL = "./assets/background.mp3";
var GLOW_URL = "./assets/yellow-glow.png";
var REWARD_URL = "./assets/reward.png";

var ANIM_INDEX = 0;
var ANIM_START_TIME = 0.75;
var ANIM_END_TIME = null;

var SPIN_SPEED = 0.01;
var ZOOM_DISTANCE = 8.5;
var ZOOM_DURATION = 0.6;
var RETURN_DELAY = 5.0;   // reward visible for 5 seconds before chest returns

// ── Glow config ───────────────────────────────────────────────────────────────
// depthTest:false makes it render ON TOP of the chest walls so it's visible
// inside the chest box. Position in model-local units (before entity scale).
// MODEL_SCALE y=2.0 → local Y 0.25 × 2.0 = 0.5 world units = mid-chest height.
var GLOW_LOCAL_Y = 1.1;    // model-local Y: centre of chest interior
var GLOW_LOCAL_Z = -0.25;     // slightly back inside the chest
var GLOW_LOCAL_SZ = 1.1;   // bigger glow (was 0.55)
var GLOW_FADE_IN = 0.08;
var GLOW_FADE_OUT = 0.5;

// ── Reward config (model-local units) ────────────────────────────────────────
// Phase 1 "squeeze":  starts DEEP INSIDE chest (positive Z), grows and emerges forward
var REWARD_SQUEEZE_START_Y = 0.50;   // Y inside chest cavity (model-local)
var REWARD_SQUEEZE_START_Z = -0.45;   // START INSIDE: positive Z = inside/behind chest front
var REWARD_SQUEEZE_END_Z = 0.2;        // END AT: chest opening (Z=0)
var REWARD_SQUEEZE_START_SZ = 0.01;  // starts tiny (squeeze feel)
var REWARD_SQUEEZE_END_SY = 0.48
var REWARD_SQUEEZE_END_SZ = 1.15;     // Reduced size: more reasonable (was 1.6)
var REWARD_SQUEEZE_DUR = 0.9;        // seconds to grow and emerge from chest

// Phase 2 "arc":  pops upward in a small arc and continues forward
var REWARD_ARC_PEAK_Y = 0.50;         // how high it arcs (model-local)
var REWARD_ARC_FWD_Z = 0.2;         // forward (toward camera) at peak
var REWARD_ARC_DUR = 0.01;           // seconds to reach peak

// Phase 3 "fall":  drops down to ground in front of chest
var REWARD_LAND_Y = 0.50;            // above ground to remain visible
var REWARD_LAND_Z = -0.5;            // in front of chest (toward camera)
var REWARD_FALL_DUR = 0.01;

// Phase 4 "bounce": one quick bounce
var REWARD_BOUNCE_H = 0.0;
var REWARD_BOUNCE_DUR = 0.01;

// Phase 5 "settle": gentle bob while reward is visible
// stays until RETURN_DELAY fires

// Phase 6 "fadeOut"
var REWARD_FADEOUT_DUR = 0.5;

// ─────────────────────────────────────────────────────────────────────────────
AFRAME.registerComponent("chest-spin", {

  init: function () {
    var self = this;
    var el = this.el;

    self._mixer = null;
    self._action = null;
    self._state = "idle";

    self._zoomElapsed = 0;
    self._waitElapsed = 0;
    self._localOrigin = null;
    self._localZoomTarget = null;
    self._localZoomed = null;

    self._glowEl = null;
    self._rewardEl = null;

    self._glowPhase = "off";
    self._glowElapsed = 0;

    self._rewardPhase = "off";
    self._rewardElapsed = 0;

    el.addEventListener("model-loaded", function () {
      var mesh = el.getObject3D("mesh");
      var clips = (mesh && mesh.animations) || [];
      if (!clips.length) {
        var mdl = el.components["gltf-model"] && el.components["gltf-model"].model;
        if (mdl) clips = mdl.animations || [];
      }
      if (!clips.length) { console.warn("[chest-spin] No animations"); return; }

      self._mixer = new THREE.AnimationMixer(mesh);
      var clip = clips[ANIM_INDEX] || clips[0];
      self._action = self._mixer.clipAction(clip);
      self._action.loop = THREE.LoopOnce;
      self._action.clampWhenFinished = true;

      self._mixer.addEventListener("finished", function () {
        if (self._state === "playing") {
          self._state = "waiting"; self._waitElapsed = 0;
        }
      });
      console.log("[chest-spin] Ready:", clip.name, clip.duration.toFixed(2) + "s");
    });

    ["mousedown", "touchstart", "touchmove", "touchend"].forEach(function (evt) {
      el.addEventListener(evt, function (e) { e.stopPropagation(); });
    });
  },

  setGlow: function (el) { this._glowEl = el; },
  setReward: function (el) { this._rewardEl = el; },

  // ─────────────────────────────────────────────────────────────────────────
  activate: function () {
    console.log("[chest-spin] activate state=%s mixer=%s", this._state, !!this._mixer);
    if (this._state !== "idle" && this._state !== "done") return;
    if (!this._mixer || !this._action) { console.warn("[chest-spin] Not ready"); return; }

    var el = this.el;
    var scene = document.querySelector("a-scene");
    var camera = scene && scene.camera;
    if (!camera) return;

    this._localOrigin = el.object3D.position.clone();

    var chestWP = new THREE.Vector3();
    el.object3D.getWorldPosition(chestWP);
    var camWP = new THREE.Vector3();
    camera.getWorldPosition(camWP);
    var dir = new THREE.Vector3(camWP.x - chestWP.x, 0, camWP.z - chestWP.z).normalize();
    el.object3D.rotation.set(0, Math.atan2(dir.x, dir.z), 0);

    var toCamera = new THREE.Vector3().subVectors(camWP, chestWP);
    var move = Math.max(0, toCamera.length() - ZOOM_DISTANCE);
    var wTarget = chestWP.clone().addScaledVector(toCamera.normalize(), move);
    var parent = el.object3D.parent;
    if (parent) wTarget.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
    this._localZoomTarget = wTarget;

    this._action.stop();
    this._action.reset();
    this._killGlow();
    this._killReward();

    this._state = "zoomIn"; this._zoomElapsed = 0;
  },

  _easeOut: function (t) { return 1 - Math.pow(1 - t, 3); },

  // ── Glow ─────────────────────────────────────────────────────────────────
  _startGlow: function () {
    if (!this._glowEl) return;
    this._glowPhase = "in"; this._glowElapsed = 0;
    this._glowEl.setAttribute("visible", true);
    this._glowEl.setAttribute("opacity", 0);
  },

  _killGlow: function () {
    if (!this._glowEl) return;
    this._glowPhase = "out"; this._glowElapsed = 0;
  },

  _tickGlow: function (dt) {
    if (!this._glowEl || this._glowPhase === "off") return;
    this._glowElapsed += dt;

    if (this._glowPhase === "in") {
      var op = Math.min(this._glowElapsed / GLOW_FADE_IN, 1);
      this._glowEl.setAttribute("opacity", op);
      if (op >= 1) { this._glowPhase = "hold"; this._glowElapsed = 0; }

    } else if (this._glowPhase === "hold") {
      // pulse between 0.6 and 1.0
      var pulse = 0.6 + 0.4 * Math.abs(Math.sin(this._glowElapsed * 2.5));
      this._glowEl.setAttribute("opacity", pulse);

    } else if (this._glowPhase === "out") {
      var op2 = 1 - Math.min(this._glowElapsed / GLOW_FADE_OUT, 1);
      this._glowEl.setAttribute("opacity", op2);
      if (op2 <= 0) {
        this._glowEl.setAttribute("visible", false);
        this._glowPhase = "off";
      }
    }
  },

  // ── Reward ────────────────────────────────────────────────────────────────
  _startReward: function () {
    if (!this._rewardEl) return;
    this._rewardPhase = "squeeze";
    this._rewardElapsed = 0;
    this._rewardEl.setAttribute("visible", true);
    this._rewardEl.setAttribute("opacity", 0);
    this._rewardEl.object3D.scale.set(
      REWARD_SQUEEZE_START_SZ, REWARD_SQUEEZE_START_SZ, REWARD_SQUEEZE_START_SZ);
    // START DEEP INSIDE chest cavity at positive Z
    this._rewardEl.setAttribute("position",
      "0 " + REWARD_SQUEEZE_START_Y + " " + REWARD_SQUEEZE_START_Z);
  },

  _killReward: function () {
    if (!this._rewardEl) return;
    if (this._rewardPhase !== "off") {
      this._rewardPhase = "fadeOut"; this._rewardElapsed = 0;
    }
  },

  _tickReward: function (dt) {
    if (!this._rewardEl || this._rewardPhase === "off") return;
    this._rewardElapsed += dt;
    var t, et, y, z, sz;

    if (this._rewardPhase === "squeeze") {
      // Grows from tiny to full size while EMERGING from inside chest (Z: positive → 0)
      t = Math.min(this._rewardElapsed / REWARD_SQUEEZE_DUR, 1);
      et = this._easeOut(t);
      sz = REWARD_SQUEEZE_START_SZ + (REWARD_SQUEEZE_END_SZ - REWARD_SQUEEZE_START_SZ) * et;
      y = REWARD_SQUEEZE_START_Y + 0.25 * et;  // rises as it emerges
      z = REWARD_SQUEEZE_START_Z + (REWARD_SQUEEZE_END_Z - REWARD_SQUEEZE_START_Z) * et;  // moves forward from inside
      var op = Math.min(et * 2.5, 1);
      this._rewardEl.object3D.scale.set(sz, sz, sz);
      this._rewardEl.setAttribute("opacity", op);
      this._rewardEl.setAttribute("position", "0 " + y.toFixed(3) + " " + z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "arc"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "arc") {
      // Short arc upward and forward (continues from Z=0 to negative Z)
      t = Math.min(this._rewardElapsed / REWARD_ARC_DUR, 1);
      et = this._easeOut(t);
      var startY = REWARD_SQUEEZE_START_Y + 0.25;
      y = startY + (REWARD_ARC_PEAK_Y - startY) * et;
      z = REWARD_SQUEEZE_END_Z + (REWARD_ARC_FWD_Z - REWARD_SQUEEZE_END_Z) * et;  // continues from 0 to negative
      this._rewardEl.setAttribute("position", "0 " + y.toFixed(3) + " " + z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "fall"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "fall") {
      // Falls down in front — ease-in (gravity feel)
      t = Math.min(this._rewardElapsed / REWARD_FALL_DUR, 1);
      var ft = t * t;  // ease-in
      y = REWARD_ARC_PEAK_Y + (REWARD_LAND_Y - REWARD_ARC_PEAK_Y) * ft;
      z = REWARD_ARC_FWD_Z + (REWARD_LAND_Z - REWARD_ARC_FWD_Z) * t;
      this._rewardEl.setAttribute("position", "0 " + y.toFixed(3) + " " + z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "bounce"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "bounce") {
      // One quick bounce (sine arch up then back down)
      t = Math.min(this._rewardElapsed / REWARD_BOUNCE_DUR, 1);
      y = REWARD_LAND_Y + REWARD_BOUNCE_H * Math.sin(t * Math.PI);
      this._rewardEl.setAttribute("position",
        "0 " + y.toFixed(3) + " " + REWARD_LAND_Z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "settle"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "settle") {
      // Gentle float bob — stays here until RETURN_DELAY fires _killReward
      var bob = Math.sin(this._rewardElapsed * 1.8) * 0.08;  // Moderate bobbing motion
      this._rewardEl.setAttribute("position",
        "0 " + (REWARD_LAND_Y + bob).toFixed(3) + " " + REWARD_LAND_Z.toFixed(3));

    } else if (this._rewardPhase === "fadeOut") {
      var op = 1 - Math.min(this._rewardElapsed / REWARD_FADEOUT_DUR, 1);
      this._rewardEl.setAttribute("opacity", op);
      if (op <= 0) {
        this._rewardEl.setAttribute("visible", false);
        // reset scale for next use
        this._rewardEl.object3D.scale.set(
          REWARD_SQUEEZE_END_SZ, REWARD_SQUEEZE_END_SZ, REWARD_SQUEEZE_END_SZ);
        this._rewardPhase = "off";
      }
    }
  },

  // ── Tick ──────────────────────────────────────────────────────────────────
  tick: function (time, timeDelta) {
    var dt = Math.min(timeDelta / 1000, 0.1);
    var el = this.el;

    this._tickGlow(dt);
    this._tickReward(dt);

    if (this._state === "zoomIn") {
      this._zoomElapsed += dt;
      var t = Math.min(this._zoomElapsed / ZOOM_DURATION, 1);
      el.object3D.position.lerpVectors(
        this._localOrigin, this._localZoomTarget, this._easeOut(t));
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;

      if (t >= 1) {
        this._localZoomed = el.object3D.position.clone();
        this._state = "playing";
        this._action.reset();
        this._action.time = ANIM_START_TIME;
        this._action.timeScale = 1;
        if (ANIM_END_TIME !== null) this._action.setDuration(ANIM_END_TIME - ANIM_START_TIME);
        this._action.play();
        this._startGlow();

        // Reward squeezes out shortly after lid starts opening
        var self = this;
        setTimeout(function () {
          if (self._state === "playing" || self._state === "waiting") {
            self._startReward();
          }
        }, 1200);
      }
      return;
    }

    if (this._state === "playing") {
      if (this._mixer) this._mixer.update(dt);
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;
      return;
    }

    if (this._state === "waiting") {
      this._waitElapsed += dt;
      if (this._waitElapsed >= RETURN_DELAY) {
        this._state = "zoomOut"; this._zoomElapsed = 0;
        this._killGlow();
        this._killReward();
      }
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;
      return;
    }

    if (this._state === "zoomOut") {
      this._zoomElapsed += dt;
      var t2 = Math.min(this._zoomElapsed / ZOOM_DURATION, 1);
      el.object3D.position.lerpVectors(
        this._localZoomed, this._localOrigin, this._easeOut(t2));
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;

      if (t2 >= 1) {
        el.object3D.position.copy(this._localOrigin);
        this._action.stop(); this._action.reset();
        this._state = "done";
      }
      return;
    }

    if (this._state === "idle") {
      el.object3D.rotation.y += SPIN_SPEED;
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;
    }
  },
});

// ─── Camera freeze fix ───────────────────────────────────────────────────────
function installCameraFreezeFix() {
  var scene = document.querySelector("a-scene");
  function blockIfHit(e) {
    var cursorEl = scene.querySelector("[cursor]");
    if (!cursorEl) return;
    var rc = cursorEl.components && cursorEl.components.raycaster;
    if (rc && rc.intersectedEls && rc.intersectedEls.length > 0) {
      e.preventDefault(); e.stopPropagation();
    }
  }
  function attachToCanvas() {
    var canvas = scene && scene.canvas;
    if (!canvas) { setTimeout(attachToCanvas, 200); return; }
    canvas.addEventListener("touchstart", blockIfHit, { capture: true, passive: false });
    canvas.addEventListener("mousedown", blockIfHit, { capture: true, passive: false });
  }
  if (scene.hasLoaded) attachToCanvas();
  else scene.addEventListener("loaded", attachToCanvas);
}

// ─── GPS status ──────────────────────────────────────────────────────────────
function updateGPSStatus(msg) {
  document.getElementById("gps-status").innerText = msg;
}

// ─── Background music ────────────────────────────────────────────────────────
var _bgAudio = null, _bgStarted = false;
function playBackgroundMusic() {
  if (_bgStarted) return;
  _bgStarted = true;
  _bgAudio = new Audio(MUSIC_URL);
  _bgAudio.loop = true; _bgAudio.volume = 0.6;
  var p = _bgAudio.play();
  if (p) p.catch(function () {
    function ong() { _bgAudio.play(); }
    document.addEventListener("touchstart", ong, { once: true });
    document.addEventListener("click", ong, { once: true });
  });
}

// ─── Place chests ─────────────────────────────────────────────────────────────
var scenePlaced = false;

function renderPlaces() {
  if (scenePlaced) return;
  scenePlaced = true;
  // playBackgroundMusic();

  var scene = document.querySelector("a-scene");

  PLACES.forEach(function (place) {
    var entity = document.createElement("a-entity");
    entity.setAttribute("gps-entity-place",
      "latitude: " + place.lat + "; longitude: " + place.lng + ";");
    entity.setAttribute("gltf-model", MODEL_URL);
    entity.setAttribute("scale", MODEL_SCALE);
    entity.setAttribute("chest-spin", "");
    entity.setAttribute("class", "clickable");

    // ── Hitbox ──────────────────────────────────────────────────────────────
    // Properly sized hitbox matching the scaled chest model (4.5 x 2.0 x 2.8)
    var hitbox = document.createElement("a-box");
    hitbox.setAttribute("width", 2.5);    // Wider to match scaled chest (was 1.2)
    hitbox.setAttribute("height", 1.8);   // Taller to match scaled chest (was 1.0)
    hitbox.setAttribute("depth", 2.0);    // Deeper to match scaled chest (was 1.0)
    hitbox.setAttribute("position", "0 0.9 0");  // Center vertically on chest (was 0 0.5 0)
    hitbox.setAttribute("opacity", 0);
    hitbox.setAttribute("transparent", true);
    hitbox.setAttribute("class", "clickable");
    hitbox.setAttribute("material", "shader: flat; side: double;");  // Ensure both sides are clickable

    hitbox.addEventListener("click", function (e) {
      e.stopPropagation();
      if (e.detail && e.detail.mouseEvent) {
        e.detail.mouseEvent.stopPropagation();
        e.detail.mouseEvent.preventDefault();
      }
      console.log("[hitbox] clicked:", place.name);
      var spinComp = entity.components["chest-spin"];
      if (spinComp) spinComp.activate();
      else console.warn("[hitbox] chest-spin not found");
    });

    // ── Glow — INSIDE chest, punches through walls via depthTest:false ──────
    // depthTest:false means it renders on top of the chest geometry so it's
    // visible even though it's spatially inside the model.
    // renderOrder:999 ensures it draws after all opaque geometry.
    var glowEl = document.createElement("a-image");
    glowEl.setAttribute("src", GLOW_URL);
    glowEl.setAttribute("width", GLOW_LOCAL_SZ);
    glowEl.setAttribute("height", GLOW_LOCAL_SZ);
    glowEl.setAttribute("position", "0 " + GLOW_LOCAL_Y + " " + GLOW_LOCAL_Z);
    glowEl.setAttribute("opacity", 0);
    glowEl.setAttribute("visible", false);
    glowEl.setAttribute("look-at", "[gps-camera]");
    // depthTest:false is the key — makes it visible through the chest mesh
    glowEl.setAttribute("material",
      "src:" + GLOW_URL +
      "; transparent:true; depthTest:false; blending:additive; renderOrder:999;");

    // ── Reward — starts inside chest, squeezes out, bounces in front ────────
    var rewardEl = document.createElement("a-image");
    rewardEl.setAttribute("src", REWARD_URL);
    rewardEl.setAttribute("width", REWARD_SQUEEZE_END_SZ);
    rewardEl.setAttribute("height", REWARD_SQUEEZE_END_SY);
    rewardEl.setAttribute("position", "0 " + REWARD_SQUEEZE_START_Y + " 0");
    rewardEl.setAttribute("opacity", 0);
    rewardEl.setAttribute("visible", false);
    rewardEl.setAttribute("look-at", "[gps-camera]");
    // Also depthTest:false so it's visible while still inside the chest mesh
    rewardEl.setAttribute("material",
      "src:" + REWARD_URL +
      "; transparent:true; depthTest:false; renderOrder:1000;");

    entity.appendChild(hitbox);
    entity.appendChild(glowEl);
    entity.appendChild(rewardEl);
    scene.appendChild(entity);

    setTimeout(function () {
      var spinComp = entity.components["chest-spin"];
      if (spinComp) {
        // spinComp.setGlow(glowEl);
        spinComp.setReward(rewardEl);
        console.log("[renderPlaces] sprites wired:", place.name);
      }
    }, 200);
  });
}

// ─── Boot ────────────────────────────────────────────────────────────────────
window.onload = function () {
  installCameraFreezeFix();

  if (!navigator.geolocation) {
    updateGPSStatus("❌ Geolocation not supported by this browser.");
    return;
  }

  updateGPSStatus("📡 Acquiring GPS...");
  var watchId = null;

  function startWatch() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = navigator.geolocation.watchPosition(
      function (position) {
        updateGPSStatus(
          "✅ GPS locked  |  " + position.coords.latitude.toFixed(6) +
          ", " + position.coords.longitude.toFixed(6) +
          "  (±" + Math.round(position.coords.accuracy) + " m)"
        );
        renderPlaces();
      },
      function (err) {
        if (err.code === 1) updateGPSStatus("❌ Permission denied.");
        else if (err.code === 2) { updateGPSStatus("⚠️ Position unavailable – retrying…"); setTimeout(startWatch, 3000); }
        else if (err.code === 3) { updateGPSStatus("⏳ GPS timeout – retrying…"); setTimeout(startWatch, 1000); }
        else updateGPSStatus("❌ GPS error: " + err.message);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
    );
  }
  startWatch();
};