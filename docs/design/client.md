# DESIGN §9, §10, §13, §15 — Rendering, UI, local-client art, the 3D board

Part of [DESIGN.md](../DESIGN.md) (the index; section numbers are global).

Boss-round prep pings use boss-field coordinates on the wire, converting the owner's board coordinates at the view
boundary; a prep scout already uses field coordinates. Live round and combat rankings retain each piece's uid so
same-name operators stay separate. Older round records without a uid retain their existing aggregate data.
During boss prep the engine searches the full shared field for a ping, while its ground picker keeps scout coordinates
in field space instead of applying the owner's placement transform; the simplified view searches its visible board.
Host-console refresh keeps existing interaction and scroll containers, unfinished inputs and expanded details intact.

## 9. Client rendering contract (public/js/render)

### 骷髅手指光标

设置 → 界面与操作可启用上游 #948 的骷髅手动画，新用户默认关闭。`settings.cursorSize` 默认自动，可选择 32–128 px 的固定长边尺寸，光标热点按相同比例定位。浏览器保存玩家的尺寸，服主策略可设置默认值或锁定。强制高对比度时使用系统指针。见 [光标说明](../CURSOR.md)。

Resting operators in the hand use 90% body scale about their feet and a downward visual offset corresponding to
0.15 tile toward the front of their existing pad (UI tuning, 2026-11-17). Shadows follow; head markers and equipped-item
icons follow the adjusted head height at their original sizes. Own and scouted prep views share this presentation.
Dragging / deployment restores normal presentation. Tile geometry, logical coordinates, tile picking, loose equipment,
temporary reserves, summons and battle operators keep their existing behaviour.

Normal healing ranges use cyan-blue battlefield highlights; damaging ranges keep orange. Placement previews and
inspected operators / healing summons resolve the same loadout record (dmgType heal or attackKind heal).
The solid fill, Pixi stripes and SVG stripes share that choice, preserving highlight groups and orientation.
This does not recolour the card mini-map or infer a healing range from profession, incidental healing, regen, or skill
text. Special skills that change the displayed ability need separate verified display metadata. Colour families follow
[PRTS combat mechanics](https://prts.wiki/w/%E4%BD%9C%E6%88%98%E6%9C%BA%E5%88%B6#%E6%94%BB%E5%87%BB%E8%8C%83%E5%9B%B4);
the exact RGB values are this UI's palette, not extracted official constants.

**Match transition cues.** A round start has one `RoundPopup` (round, income and spectator state). Entering rest,
ordinary combat or an Improv draft adds no central phase banner; the top bar still identifies the phase. A shared
multiplayer draft reaching the viewer's unpicked turn plays one `轮到你选` cue and its sound. Solo simulation,
spectators and personal 教鞭 choices do not play that cue (official solo recording in PR #946, history §37.230,
revising the solo rule retained in §37.225). `screens/game.js` owns the cue, using the installed theme's
existing banner or the default disc, never both; the choice overlay keeps its persistent turn status and countdown.
A queued or visible cue expires when that turn ends, its card is picked or the phase changes, and loading theme art
does not replay a consumed turn. The round plate may finish before the cue; it never causes a second round plate.
Source: player report and confirmed acceptance criteria, 2026-11-14; [official solo recording](https://github.com/sganggs/Stronghold-Protocol/pull/946#issuecomment-6881541711),
2026-11-15 (round 3, about 36.5 s); no gameplay or simulation changes.

Match-information bond entries (#915, history §37.98) open the existing `BondPopup` directly: the in-game chips,
briefing discs and strategy information discs share its effects, member list and ban marks. `MatchBondDialog` shares
Modal's focus stack; Escape or its backdrop closes the card alone and restores its trigger. A strategy-turn change
or leaving preparation also removes it. In-game ownership, live layers, morph rules and member skins use the existing
view data; opening a member closes the information overlays before showing its operator card. Before combat the
member grid is informational. Mode activation bans and drawn incomplete lineups keep their existing distinct meanings.
On 规程, when the owner's bond entry carries `effectId`, the popup and the strip tier read that effect
(`effectDescParams`, `displayThresholds`, `params`) instead of the bond's own effect. The effects column shows the
current command line, each replacement the battle uses, and a retained opening passive when that buff is still the
opening band's. A zero-count mapped row is popup data only; the strip does not draw it. A mode-off bond stays the
grey disc and does not take the replacement text.

**Operator skins (§34.23, [SKINS.md](../SKINS.md)).** [ASSUMED] Retain received skin IDs separately from displayed
skins so the other-player switch restores loaded units when re-enabled, including boss prep partners. Any-phase
`room.skins` refreshes owner/private and existing scout views; public seat choices update current battle rendering
without restarting playback or changing the sim / BattleSpec. Resolve every surface's skin from the effective
operator body (official `activity_table` `charShopChessDatas.backupCharId` for stand-ins, the pick for DIY slots).
Outfits following that body and live refresh timing are cosmetic UI assumptions; gameplay and golden results stay unchanged.

**Studio test console (0.3.1).**

The maintainer's standalone battle sandbox is `/studio/console.html` (history §34.8; format and limits in
[PLUGINS.md](../PLUGINS.md#test-console)). Its options/build API uses the existing local-network studio gate and key.
The server validates and builds a vanilla BattleSpec using match wave/placement helpers; the browser's real sim and
field view run it without rooms or result submissions. Editing resets to tick zero, runs start paused, stepping is
one or thirty fixed ticks, speed is 0.25×–8×, and a hidden tab pauses. JSON saves the setup and seed; the last valid
setup persists in this browser. Official/prep effects outside that single battle are named as unsupported.
A full match is a separate host test room (history §34.8): the sandbox does not open one and does not send `g.test`.
The lobby only offers creation when `welcome.testMode` is true. Joining/watching requires a test acknowledgement;
recent room chips, room/briefing headers, HUD/watch views and settlement keep the test mark. The host dock sends
validated commands and renders the public audit tail. Test results and quits never enter local history, awards,
statistics or badges; the live marker latches until the match is cleared.

`createFieldView(host, { …, playbackTime: () => gameSeconds })` optionally drives visual animation time from the
caller's simulation clock, allowing exact pauses/steps in the console. Ordinary views omit it and retain their
wall-clock/interpolation timing. Official effects still follow the snapshot clock; the console observes only its
own renderer's loaded instances/procedural calls. These diagnostic counts depend on assets and rendering, never
participate in simulation results, and are distinct from damage/heal totals. Match test commands are not part of this page.

Bond-layer audio (#482): live own preparation gains arrive as `m.layer`; the displayed battle's `layer` tuples
play the same `bondUp` cue. A gain of several layers plays once, including gains to inactive bonds. The official
`ON_ACT1AUTOCHESS_ADD_BOND` bank allows one sound and replaces the oldest; there is no added cooldown. Existing
bond activation cues use this same channel. State snapshots, settlement backfill and buffered field-entry events
do not generate layer cues. Field entry, leaving the game and muting cancel playing or still-decoding layer audio.

`import { createFieldView } from './render/app.js'`

```js
const view = await createFieldView(canvasHost /* HTMLElement */, { data, assets, audio })
view.setStage(stage)                         // draw tiles (procedural), devices
view.setCamera(kind /* 'prep'|'normal'|'unite'|'boss' */, { rect, side, shop, ms })  // animates camera; shop: false = the
                                             //   folded shop's prep camera (official shop-collapsed framing, §21.27);
                                             //   ms overrides the flight duration — the shop fold / unfold zoom takes
                                             //   the short FOLD_CAMERA_MS (render/app/tune.js, GitHub #602).
                                             //   设置「部署时镜头缩放」 (deploymentZoom, default off) controls that zoom;
                                             //   off, a pickup changes neither the shop fold nor the camera (§34.3).
                                             //   Opening 敌方情报 during a held drag leaves that one-shot restore owed
                                             //   until the pen closes [ASSUMED] (§34.3).
                                             //   'pen' pans to the enemy preview pen in 0.25 s (see below)
view.setPrep(privateState, { editable })     // render hand/temp/board pieces as chibis (spine or fallback); editable enables drag;
                                             //   a merge's new elite on the board plays fx.promote instead of fx.deploy (render/promote.js, §20.11),
                                             //   also after a battle (a merge between two preps: the last prep state is kept, §20.14);
                                             //   an operator new on the bench, a merge's elite and a piece put on another board tile land (§31.8)
view.replayDeploys(uids)                     // the round start: the own board's pieces land one after another, 50 ms apart (§31.8)
view.enterBattle(fieldMeta)                  // switch to battle rendering for m.field
view.pushSnapshot(snap) ; view.pushEvents(ev)   // interpolated rendering (100 ms buffer)
view.highlightTiles(tiles, style)            // legal/illegal placement, range preview
view.on('pieceDragStart'|'pieceDrop'|'pieceDragEnd'|'pieceClick'|'pieceHover'|'tileHover', fn)
   // pieceDrop: { uid, target: {area:'board',row,col}|{area:'hand',idx}|{area:'outside', clientX, clientY} }
   // area 'outside' lets the DOM UI decide: released off the grid or over DOM covering the canvas (the shop bar), mouse
   //   and touch alike — there is no drag-to-sell, the piece goes back
   // the drop target, its highlight and tileHover while dragging = the tile under the POINTER; an item dropped on a
   //   tile equips the unit standing on it (§18.1); a dragged unit is drawn standing on that tile while it is a legal
   //   target — a board tile or a bench slot (render/drag.js dragStandTile), the official deploy drag — and held under
   //   the pointer elsewhere (DRAG_HOLD_TILES), an item plate on the pointer (§27.62)
view.pieceScreenRect(uid)                    // the drawn body's rect { left, top, right, bottom, width, height, x, y } (tooltips / overlays)
view.tileScreen(row, col)                    // { x, y, s, poly } client px of a tile top (direction wheel geometry)
view.holdPiece(uid, {row,col}|null)          // keep a dropped piece on a tile while its direction is chosen
view.setPieceDir(uid, dir)                   // show a prep piece facing UP|RIGHT|DOWN|LEFT (wheel preview / stored dir)
view.resize() ; view.destroy()
```

`SnapshotBuffer` uses only the `teleport` fx with `kind: 'parasite'` and a unit id as an attachment position cut,
including moves shorter than the usual 2.5-tile snap threshold (假想敌：淤困). The cut survives cosmetic event
consumption and prevents the new position from being extrapolated as walking until the next snapshot confirms
movement. Other teleport effects retain the normal distance-threshold interpolation rule.

`createFieldView(host, { …, signal })` takes an `AbortSignal` (0.2.2, GitHub PR #302 by @siruimei07): an abort during the build — the Pixi load, the manifest, the fonts, the board art and the 3D board waits — destroys what the attempt made (the canvas, the ticker, the listeners, the observers) and rejects, a failure while it is built releases the same partial resources, and `view.destroy()` is idempotent. `ui/fieldHost.js mountFieldView(host, { signal })` aborts that signal when the engine fails, times out (12 s) or the owner unmounts, disposes a view a factory returns after that, and never clears the other children of `host` — the simplified view and a newer mount share it.

Asset URLs (0.2.6, host bandwidth layer 1): the client takes every art, model and audio URL from `data/assets.json` and `data/local-assets.json` and builds none itself, so the content-hash segment the server puts in front (`/assets/~<hash>/…`, docs/ASSETS.md "The committed manifest and the served manifests") needs nothing on this side: `validSpine` still sees `.skel`, pixi-spine finds the atlas and its pages under the same segment (a model shares one hash), audio is fetched as `/media/~<hash>/…`. The two URLs the client derives from another file's — the 3D board's `tiles.json` beside the atlas and the token death sound beside `charDie` — are served `no-cache` (the board) or drop the segment (`shared/assetPaths.js unhashedUrl`, the sound).

Enemy preview pen (`render/pen.js`, `render/app/view.js`; research 09 §2): in prep the next round's enemies (`m.private.nextEnemies`; a scouted teammate's from their `m.field`) idle in the pen, rows 14–18 × cols 7–13, no bars, facing left. The pen shows with the prep camera — the own board, its shop-folded framing (the deploy fold included), a scouted teammate's board (their pen), back from the pen view (返回战场) — and with the pen camera (🔍▶▶, `setCamera('pen')`): the 3D board builds the pen block (`boardArea` → `AREAS.normal`: rows 13–18 × cols 6–14, the pen's two red gates (15, 7) / (18, 7) also present), the 2D board draws its rows (`bandFor` / `fieldRows` 6–18: the same pen in both, only the lit rect moves) and its figures show (`showsPen` / `penShown`; `view.stats().penHidden`). At the official prep framing its front rows stand at the top right of the view, beyond the board behind the upper gate, as in the official 休整期 (research 09 §2.1; the maintainer's recording, decision of 2026-10-15), so 🔍▶▶ pans to what is already in view. The battle, 联防, boss and hidden cameras never show it, nor does the Final Assault / Hidden Core prep (its frame ends far below the pen; the round's leader stands on the boss field instead, `leaderShown`). A camera flight keeps both ends' areas and rows and shows the pen when either end does (`restView` / `flightView`), except a flight from the prep camera into a battle camera: the pen goes with the battle start (`enterBattle` also empties its figures) and comes back as the next prep's flight begins. Superseded: user playtest #2 item 6 (2026-09-29) kept the pen to the pen camera ("the battlefield with the waiting enemies above it looked wrong — after 返回战场 and in every battle"); the maintainer's decision of 2026-10-15 reversed that for the prep camera, battles stay as they were (DESIGN §32.14.30). The DOM fallback (simplified view) still shows its pen only behind 🔍▶▶. Gate collection is independent of the pen block and figures: the 3D board keeps S/E gates from the whole grid across ordinary battle cameras (PR #595, §35.69 / §35.110); only `AREAS.boss` limits gates to its own arena. The 2D fallback keeps collecting its wire boxes from drawn rows.

Visuals: oblique perspective board (tilted ~30°, trapezoid tiles), raised highland blocks with side faces, road/floor/forbidden styles per research 07 §7, pulsing red gates, blue objective (3D board: `materials.js gateMaterial` after the client's `Torappu/Particles/Additive` / `AlphaBlend` — 2 · _TintColor · texture on the texture's stored values, alpha clamped; the start box tinted red (1, 0, 0) with alpha 0.134 → 0.229, the objective's additive part blue (0, 0.0897, 1) with 0.16 → 0.097, its alpha-blended part (1, 1, 1, 1), from the client's 2 s clip, `scene.js GATE_TINT` — the clip's keys are cubic segments with flat ends, a smoothstep between the two values (`gatePulse`); before, an untinted texture × a gain tuned by eye left the red box's dashes and glyph white, GitHub PR #571 comments; **[ASSUMED]** which of the clip's two renderers is which box, and white vertex colours), dashed hand pads. Units: Spine (Front/Back rule, feet anchored — flying units hover `FLY_HOVER` 1.3 tiles up, the client's 0.35 in character space, research 12, §25.13.5 — an enemy flyer from the road whatever tile it crosses (GitHub #277) —, shadow sprite on the ground), elite gold outline glow, tier chip, HP bar (green ally / red enemy), SP bar (skill ready glow; while an ammo skill runs it is the magazine instead — a yellow cell per round, emptying from the right, `b.snap ammo`, and the skill draws no standing aura, UnitInfo `ammoSkill`; with 设置「弹药数量」 on, its count `left/magazine` under it, §31.9), 斩业星熊's 我执 pool as a red bar over her drained HP bar (`b.snap neg`), 伺夜's 狼群 count as a row of diamonds under the bars, the lit ones the 狼影 left (`b.snap wolves`; 0.2.2, GitHub PR #303 / #378 / #383), 魔王's 「微尘」 as that many sprites of her own `C_Eff_Moire_B` region circling her at 1.15 tiles and 30°/s (the hidden 5★'s own orbit; S2's `outside_radius` widens it to 2 tiles, `b.snap motes`: 3, six while S2 runs, one less for six seconds after a mote touches an operator — a decoration only: the 4★'s collision is a whole-circle check, and the hidden 5★'s ring is not drawn yet), status icons, the element gauge row under the bars — icon + white bar of the remaining 元素值, element-coloured refill during a 爆发冷却 (§18.3, §20.8); enemies drawn × their official prefab factor (enemies.json `modelScale`, §20.4); an enemy's mode — the `form` of a sim fx (`shared/protocol.js fxForm`), or UnitInfo `form` for a view built later through `render/app/info.js renderInfo` — switches clip sets (`render/units.js FORMS`: 掠海漂移体 crawl, 暴鸰 bombed, 转译基底's forms, the 逐火 embers, the leaders' 重生, 守墓石像, the 孤岛风云 prisoners' warning and 解放; closing clips timed from the fx `dur`), a one-off cast (`PROJ[kind].once`) plays once, and a local-only model's web alias is tinted (`ALIAS_TINT`: 灼热 / 炽焰源石虫, §21.14); damage numbers (phys orange-white, arts purple, true white, heal green); projectiles drawn per kind, hit sparks and melee slashes, skill activation bursts and auras (§17.3); death fade for enemies, summons and devices — a knocked-out operator stays on its tile in its held Die pose under a redeploy ring (§18.3); leak flash at the objective. Fallback when Spine missing/failed: avatar in a rarity-coloured diamond with bob/lunge tweens — a failed or timed-out model is loaded again (bounded), and a view re-resolves its model and avatar when the asset manifest arrives late or the tab is shown again (§21.27). 60 fps target with ≤ 120 units (a crowd draws its Spine units through the cached atlas, `render/impostor.js`, each refreshed every k-th frame: the refresh turns follow this frame's update order — `ctx.impostorSlot()`, a counter reset at the start of every frame — so a frame refreshes ⌊n/k⌋ or ⌈n/k⌉ of n units instead of whatever random per-unit phases gave, and a unit not refreshed for 2k frames is refreshed regardless; GitHub PR #334 by @Cloudnyco, issue #327 step 1 — its step 2, a time budget by priority, is not done; a model whose pose cannot change — `SpineActor.poseHeld()`: a knocked-out operator in the held end of its Die clip, a frozen model — is neither re-posed nor redrawn, only its clock runs, until a new clip, a revive, a wind-up, a form's closing clip, a clipping switch or a zoom past the impostor's rescale threshold; an impostor's slot is sized from every clip the unit can play — measured once per skeleton, a few frames after the model loads (`render/spine.js clipBounds`, sampled within a 2.5 ms frame budget; until then the unit is drawn directly); no model shows its setup pose (one frozen before its first update — built while stunned without a stun clip — shows its clip's first frame) —, a clip too large for that box (`render/units.js impostorBox`: mostly a deploy drop from above) is drawn directly while it plays, and the atlas draws every slot clipped to its own rectangle (a scissor rect; every batch flush gets its own vertex buffer, which Apple GPUs need), so no pose is cut and nothing is left in another unit's slot (GitHub #542, §31.6); the redeploy rings draw one shared rasterised label per number, `render/textures.js downLabel`, the same pixels as a Text of their own). Picking (which unit a press / hover / dropped item is on) and the drag target follow one rule, `render/pick.js` — the tile under the pointer (§18.1); the Spine store never hands out a skeleton whose unload is in flight (§17.1).

A clip that paints every slot with one colour key of white at alpha 0, on a skeleton whose setup pose is opaque and that still has another clip, is drawn at the setup alpha (`render/spine.js restoreFlatHiddenAlpha`, before the mesh is built). 卡尔顿 (`token_10073_morphs_ghost`) is the extracted case: Idle, Attack, Start and Die are that key on all 31 slots, Default (duration 0) is already opaque, and the bone curves still move. The client's `Torappu/Spine/Skeleton-AlphaSplit (Z-Distorted)` writes output alpha as texture alpha times vertex alpha, and the Front renderer has `pmaVertexColors` on, so those keys upload a zero vertex colour and the body draws no pixels. [ASSUMED] the battle `SpineAnimator` puts the setup alpha back after that first-frame key (`_ResetSetAlphaInFirstFrame`); the method body is not in the shipped assets. A one-slot model is left alone (战术锚点's Idle hides its only attachment and the manifest plays Default). A slot born transparent, and a real fade (two keys, or one form such as `enemy_1269_nhfly` Die_2), stay as authored.

Enemy skill clips (§35.19, §35.48): a sim ['cast', id, slot] swaps the unit's `skill` role to its slot's clip
(`anims.skills[slot]`, `UnitView.setSkillSlot`), which the SKILL anim code right after plays. A slot marked `strike` is an
attack-class skill the sim casts inside one of its attacks (its `before` hook, no skill window: 杰斯顿·威廉姆斯, “碎铳之簧”):
the 'atk' of that tick plays the slot's clip in place of the attack clip (`UnitView.onCast` within `STRIKE_WINDOW`; the
wind-up look-ahead `app.js onUpcoming` passes a cast of the attack's tick to `windUp`; `SpineActor.castStrike`), the next
plain attack its attack clip again. A form's clip set without a `skill` role (锏's second form) keeps the slot clips.

An attack-turn cast (§35.57) instead sends `['cast', id, slot, dur, clip]`, with no accompanying 'atk'. `clip` is the
official ability's clip length in seconds; `UnitView.onCast` plays `anims.skills[slot]` (else `anims.skill`) once at its
own speed through `SpineActor.castStrike` / `attack`. When `clip` is 0 the ability names no animation and the model
plays its attack clip [ASSUMED]. `app/windup.js` / `UnitView.windUpCast` start the clip ahead of the cast so its strike
frame aligns with the event; rendering consumes that wind-up without restarting it. Subsequent plain attacks keep
their attack clip.

The pre-game text fit (§35.56): while a strategy status shows, the draft's step name gives way at 大 / 特大 at any
width, and at heights ≤ 640 px; 小 / 中 retain it in taller windows. The guide button keeps its width. On short screens
(≤ 520 px tall), the briefing's step name may wrap, its header grows, and the 机变 timing line sits below its title.
Korean card text wraps between words; Japanese follows strict line breaking. [ASSUMED] font caps and the briefing
reroll banner's bottom margin follow the measured header / footer geometry (history §35.56).

Picture-only outfits (B6, §35.4): per the maintainer's 2026-10-18 option A, a `skins` record with pictures and no
Spine is wearable, labelled 「仅更换头像与立绘」. Owner-specific cards / panels / results read that seat's choice;
missing pictures and the battle model use the effective operator's defaults. The canvas shop's cards follow the shop
owner's choice too, through `cardModelFromSlot`'s `ownerSkin` resolver (§37.240). #686's visibility switch and
stand-in / DIY resolution remain in force. [ASSUMED] E2 picture and illustration fields count too; metadata alone
does not. Official field separation and the exact fallback / live-update contract: [SKINS.md](../SKINS.md).

### Complete equipment HUD

`UnitView.setItems` in `public/js/render/units.js` draws every equipped item, including zero-slot equipment.
It balances the icons across rows of at most three. Rows are centered independently and grow upward from a fixed
bottom edge. Equipment progress text clears the lowest row. The layout is a rendering convention [ASSUMED].

### Official battle effects (官方特效; render/vfx, 0.3.0)

Local account avatars (#21) use an explicit 1:1 crop before saving: drag or arrow keys move the image, a slider zooms,
confirmation exports a 128×128 JPEG and cancel leaves the saved avatar unchanged. The same account store supplies the
lobby, waiting room and in-match avatar components; local image bytes are never sent to the server. The host-console
avatar preference sets the default for new rooms and defaults off; existing rooms retain their selected value. With it enabled,
human seats without a locally known avatar use a name glyph, while in-match AI keeps its strategy icon (robot fallback before
selection). Strategy/planned-bond details retain their icon and description through hover/focus/tap.
During the 协议启动 transition, shared avatars remain cached by playerId even if the room code changes; the boot cards
show the avatar directly without a strategy tooltip wrapper. A full avatar frame replaces the cache, including removals.

`public/js/render/vfx/` plays the official battle effect prefabs that `tools/local-extract/fx.py` extracts from the
player's own client (the format: DESIGN §33, docs/design/vfx-format.md) on the 3D board. It is client-only: it draws
events the field view already receives, and the simulation, the protocol and the golden results do not change. The
history and the open points: DESIGN §32.14.25.

- **Files.** `available.js loadFxList` fetches `data/local-fx.json` once per page (the served view carries hashed URLs;
  an empty `{ groups: {} }` or a 404 means none; without it the Phase 1a `fx` groups of `data/local-assets.json` serve).
  `library.js FxLibrary` loads `index.json`, `textures.json`, the descriptors (compiled once per prefab:
  `effect.js compileEffect`), meshes (`normalizeMesh`: colours written as bytes are read as 0…1) and the WebP textures
  (`tex/half/` on the light tier) as they are needed. At the prep → battle switch the battle's units' keys are loaded
  (`wiring.js begin`; a unit that joins later, at its spawn event: `more`) and their programs and textures go to the
  GPU a few per frame (`system.js warm`, `WARM_MS` 2 ms); a texture on the GPU is not decoded again.
- **Simulation.** `psys.js` interprets Unity's ParticleSystem: the main module, emission (rate over time and distance,
  bursts with cycles and probability), the shapes, velocity / limit velocity / force / inherit velocity / noise /
  rotation / size / colour over lifetime and by speed, texture sheets, trails, sub-emitters, prewarm, start delay,
  simulation spaces and scaling modes (a particle's size × the scaling mode's scale per axis, a local-space one's as it
  is now: DESIGN §33.5), in fixed sub-steps of at most 1/30 s with a seeded generator. `clips.js` samples
  the prefabs' clips (transforms, active flags, material, renderer and system properties). `effect.js Effect` runs the
  hierarchy and the behaviours: ParticleEffect (delays, loop and stop fade, max lifetime, direction helpers, spawn
  location), ProjectileEffect, FxDelay, FxUVTweener(Advance), FxUVRotation, FxLODSetting, FollowMountPoint /
  FollowOwner, FollowDirection, OnPlay / OnFinish emitters, the Switchable*Effect variants, ColorModifier and
  PauseEffectIf (its CheckType conditions that a view can answer: facing, abnormal flags, sleep).
- **Clock.** The battle clock: the advance of the interpolated render time each frame (`app.js frameBody`, at most
  0.25 s), so the effects follow the game speed and stop with a paused or stalled battle.
- **Drawing.** Two passes in the Pixi stage, `vfxGround` (renderers lying flat within 0.25 of the ground, and those
  the client sorts before the units — a lower sorting layer, or the Default layer with a negative order: DESIGN §33.6
  — under the units) and `vfxOver` (the rest, over the units and the procedural fx), drawn with raw WebGL2 in Pixi's
  context
  (`gl.js FxGL`; Pixi's state is reset after the pass) and the board's camera: `system.js unityViewProj` maps the
  Unity battle frame (board frame through C = diag(1, 1, −1) about the centre (10, 9)) through `projection.js`'s
  camera, pixel for pixel. The entries of every live effect are sorted as Unity sorts them (sorting layer, order,
  render queue, distance back to front) and contiguous draws of one material are merged; a ZTest material tests
  against a depth pre-pass of the board's tile heights. The Pixi canvas is transparent over the three.js board, so the
  blend factors are rewritten for premultiplied compositing: a straight alpha blend becomes (One, OneMinusSrcAlpha),
  additive blends keep the destination alpha, and the Multiply family darkens through (Zero, SrcColor).
- **Shaders.** `glsl.js` holds GLSL ES 3.0 programs written for the client's particle shader families (no official
  source is in the repository): basic, legacy premultiplied / alpha-blended, standard unlit, dissolve (tween, vertex
  colour, double, custom data), disturb (origin, anchor, custom data, ramp), ramp, mask, rim, flipbook and multiply,
  with `_Time` on the battle clock, the custom vertex streams and FxUVRotation as DESIGN §33.6 / §33.11 resolve them.
  A shader of no ported family (GrabPass distortion, RGB split, blur, toon, matcap, outline, …) draws with the basic or
  dissolve program by its name and is logged once (`materials.js fallbackLog`).
- **Wiring** (`wiring.js FxWiring`, from index.json §33.12). An attack: its cast rows on the attacker — the
  ON_CAST_START ones when the attack's wind-up starts its Spine clip (`app.js onUpcoming` → `castStart`, as far into the
  effect as the clip started), the ON_SPELL_ON ones at the 'atk' event; a NONE row's first slot, a directional row's
  slot for the facing, `hookEffectAfterFirstAttack` / `onlyOnce` by the unit's attack count; a looping row, and a
  looping prefab on a one-shot row, stops at the cast's end: the clip's end at its own speed, else after 0.6 s —, its
  `castTarget` / `inputTarget` rows on the target, its projectile's flying effect (the projectile class's own, not a
  chain line or a harpoon's rope: `flight.js projectileParts`) flown from the muzzle — the bone where the model draws it
  at the attack clip's strike frame — to the target's HitPoint in the sim's flight time (homing, the client's Paracurve
  arc and AmiyaS2 wobble) with `onHit` on arrival — a harpoon's rope stretched from the shooter's point to the head
  (its LineRenderers' end points: `effect.js linkLines`), its `toTargetOnStart` / `toTileOnStart` on the target and
  its tile as it starts, a timer projectile's hit at the end of its life (§33.16) —, its hit rows when a melee or
  direct blow's damage lands (else the generic hit by damage type) — a projectile attack's with its projectile's hit, the
  damage or heal the sim lands for a shot before its drawn hit covered by it (round 46, §33.16 "Hits against the sim's
  timing") —; a direct ranged attack with official rows draws no procedural shot; a chain's bounces after an official
  shot of a chain projectile draw its line and hit (`wiring.chain`). One attack on several targets — the sim sends an
  'atk' per target in one tick — casts once (its target rows play on each). Index version 2 (0.3.0 Phase 3c, §33.16): a
  melee blow of a unit that is blocked or blocks (UF.BLOCKED), and every attack of a mode without `attack`, plays the
  mode's `combat` (so does a 领主's ranged-kind 'atk' on the enemy it blocks, round 46); a group ability plays the sub-abilities that fire (a Parallel group all, a Random group one picked by
  a seed of the unit's id and attack count, the others the one that fits the attack's kind) and flies the first one's
  projectile; a MultiHit emitter's hit groups play by the hit's order in the blow's frame (group min(k, last); in turn
  with `useLoopHitEffect`, seeded with `useRandomHitEffect`, the first only with `oncePerTarget`) and its rows without a
  group on every hit; an UberAnimation replace group's rows play with their animation (index v3: `loopType` 0 in turn, 1
  a seeded pick); an InCertainMode emitter's rows only in its mode; a VigilWolf row bound to a buff of its owner never.
  Index version 3 (Phase 3d): a group's `select` picks its sub-ability (parallel all with its main first, random seeded
  and never the previous one with `diffFromLast`, loop / sequential in turn, the first of the attack's kind else, a
  burst attack left out); a shot leaves from its ability's `mount` (a `mountGroup`'s points in turn or at random) and a
  multi attack flies its `additionalTimes` follow-up shots every `triggerDelta` s. Also the generic heal hit, the status
  loops (`generic.status` by the sim's status names) on the unit's mount point while they last, and the unit's own death
  / deploy effect or the generic one. A drawn official hit replaces the procedural spark and slash (the numbers stay);
  what index.json does not drive — a unit it does not list, a chain no official shot opened, an enemy skill no signal opens (Skills,
  below), a talent no signal binds (Talents) — stays procedural. `mounts.js` reads the skin's points (HitPoint, Muzzle,
  HeadPoint, Special points; front / back skeleton, mirrored for a unit facing left) at the unit's feet — a point a
  BoneFollower keeps on a Spine bone where the model draws that bone (`UnitView.boneOffset`) —; an effect with a
  FollowMountPoint follows its point, a weapon effect (and a MUZZLE_POINT / Special-point spawn) with the point's
  rotation; a mode's facing variant plays for the unit's facing (DESIGN §32.14.36). A prefab root's authored position is
  dropped and its rotation is the spawn location's — the unit's Graphic tilt at FOOT / HIT / HEAD (`mounts.js
  spawnRotation`, `graphicRotation`), none at MUZZLE_POINT_WITHOUT_ROTATION, NONE, the ground spawns and a point of the
  ground — so an effect authored standing stands facing the camera (荒芜拉普兰德 S3's seal, 能天使 S3's light bars); a shot
  whose movement comes back (跃跃's boomerang) flies back to the thrower's HitPoint after its hit (DESIGN §34.6). An
  effect played before its prefab loaded is placed by index.json's summary (`prefabs[key].spawn`, its FollowMountPoint's
  `follow` point from the first frame) and takes up its rotation, direction and pause behaviours once loaded (round 46).
- **Skills** (0.3.0 Phase 3b – 3d, `skillfx.js SkillFx`, owned by the wiring; the plans of `skills.js`, DESIGN §33.12
  and §33.16). A battle unit resolves once to its official skill and plan (its data record: `ctx.lookupDef`) and its
  秘术师 charge plan. ['skill', id, 1] plays the plan's `start` and `range` and starts its `loop` (held for the skill:
  stopped with the effect's own fade on ['skill', id, 0], the unit's death, leak or retreat, the battle's reset); 0
  plays `end`. A view built mid-battle (a reconnect, a watched field) starts the loops from the snapshot flag UF.SKILL;
  a passive loops while the unit is deployed (its start one-shots once per deployment; a PASSIVE skill its kit runs
  as a timed one — UF.SKILL seen — follows its events); `ready` loops while sp ≥ spMax > 0 and the skill is off. While
  the skill is on its attacks use the plan's mode (`modeName`; the old `S<n>` rule without a plan): a skill with an
  attack ability of its own replaces the mode's rows with its own for an attack of its kind (a heal, a shot, a blow — 斩业星熊
  S2's shield throw is no melee blow) — cast and range on the owner (ON_CAST_START rows with
  the wind-up: `app.js onUpcoming` sees a ['skill', id, 1] queued before the 'atk'), `aim` on the target, its hit
  groups on the target (the k-th HP 'dmg' — or 'heal' — on it in that frame plays group k; an element gauge fill is
  no hit), its own projectile for a ranged one —, else its `each` rows join the mode's; the buffs of its attacks loop
  on their targets for the blackboard's duration (a status loop of the same key takes over); `trigger` plays on the
  owner's damage (once a frame). An instant skill whose kit made no attack between 1 and 0 plays its attack's cast
  once. 深靛's stored energies (b.snap `energy`, sent whatever 设置「显示弹药与能量数量」 says): each store plays its one-shot and
  lights the next slot's loop at its Special point; an attack flies one projectile per stored energy from its slot
  beside the shot (the sim's 1 + n hits) and the slots go dark; a death or redeploy dims them. When the official layer
  shows a skill, its procedural activation burst and aura are not drawn, and neither are the kit 'fx' it stands for
  (`simFx`): a cast flash on the owner in the frame of the skill start or, tagged with the skill, while its loops play;
  a skill-tagged fx standing for the plan's `pulse` rows (its buff's ticks on the owner, its other hits away from it),
  which play there; and `skills.js FX_BINDINGS` (克莱门莎 S3's 'lock': her skill projectile's mark and three strikes on
  the tile, which also stand for her 'blast's there). A skill with nothing official (no plan, or none of its rows
  extracted) keeps the procedural burst and aura. An effect a plan reaches two ways (a buff's `_buffs` and
  `_extraBuffs`) plays once. A skill attack flies its ability's projectile (index v3 `projectileKey`, else the naming
  rule) and the buffs of its attacks last their `life` (LIMITED: its time or the record's blackboard key; INFINITY: the
  skill; IMMEDIATELY: once). Enemies (index version 2): an enemy's skills by its data record's `skills[].prefabKey`
  (the slots); a skill's window opens on ['cast', id, slot, dur?] (the sim sends it since 0.3.0 Phase 3d: SIM.md) or,
  for an enemy whose record has a single skill, when the snapshot's anim turns SKILL (the sim holds it 0.5 s after an
  ability fires): its start, range and loops play and the enemy's attacks in it use the skill's attack rows (with no
  attack in its first frame, its attack's cast plays); it ends once the anim leaves SKILL and its `dur` (else 0.3 s) is
  over, or on the enemy's death or leak. An enemy in a form whose name is one of its modes' attacks in that
  mode and plays that mode's copies of its skills. A summon's skill — its record's, else the only one its unit has —
  plays like an operator's.
- **Talents and abilities** (0.3.0 Phase 3d, `talentfx.js TalentFx`, owned by the wiring; the bindings of `talents.js`,
  DESIGN §33.16, index v3 §33.17). A battle unit's talents in force — an operator's by its record's talents through
  `talentKeys` (a module's with its module, the trait's always, a node valid with one skill only with it), an enemy's
  all — and its common / general abilities and trait play by `when`: deploy talents at the 'deploy' (an enemy's or a
  summon's 'spawn'; render/app.js `wiring.spawned`) once per life, with their loops while the unit stands; passive ones
  while it stands (a mode's copy, a general ability, while that mode is on); toggles while their checkers hold on the
  snapshot (HP ratio, UF.BLOCKED, the 隐匿 UF.STEALTH, a blocked checker's restore delay); an enemy's 重生 from the
  knock-out form fx (the handler's loop) to the stand-up fx (its end, the 无敌 loop for the enemy record's blackboard
  time, the buffs it leaves) — render/app.js hands every form fx to `wiring.form`, which also sets the unit's attack
  mode from the data (`talents.js formModes`: a 重生's second form, a husk's, 风丸's 替身 → Stand); a node a template casts on
  the sim's fx (a fatal blow's 'substitute' / 'undying', the stand-in's end 'swap' / 'dollEnd', the skill start, the
  deploy); a talent attack on the kit's 'extraAttack'; an arts barrier's talent until 'shieldBreak'. One effect plays
  once per spot whichever binding wants it. When the official rows draw a kit fx's or a form fx's moment, its procedural
  fx is skipped.
- **Floating units** (0.3.0 round 46, `funnelfx.js FunnelFx`, owned by the wiring; the plans of `funnels.js`, DESIGN
  §33.18). The 驭械术士's units are effect prefabs the official attack abilities show at the operator's Special points: at
  home their loops (a mode attack's FunnelEffectEmitter idle — its back and overload variants —, or a funnel shot's
  passive look, which TalentFx leaves to FunnelFx) follow the point where the model draws its bone, with the point's
  rotation (their FollowMountPoint, as the wiring places every one: `mounts.js`, DESIGN §32.14.36); with the owner's
  'atk' the attached units (荒芜拉普兰德) leave home and each lands with its 'dmg' after the body hit (the wolf's lunge),
  then comes back; a funnel shot flies from its mount (洛洛, 至简, 耶拉, 澄闪, 至简 S2's own);
  the kit's 'drone' fx are the remote units' hits (洛洛 S2, 耶拉 S2, 澄闪's skills: the unit beside the enemy, its groups in
  turn, the overload look; it returns after 2 s without a hit or at the skill's end); 荒芜拉普兰德 S3's 'drones' /
  'droneLock' / 'drone' drive her dispersed wolves (spread, chase, latch, hits, the trace and latched marks). Those kit
  fx (the light pillar, the reticle, the overload chevrons) are not drawn procedurally while the units' effects are
  there; without them the procedural look stays.
- **Budget.** Tier 完整 (`full`: up to 220 effects and 6,000 particles, full-size textures) and 精简 (`lite`: 90 and
  2,500, half-size textures, half the emission, the prefabs' FxLODSetting nodes off, no rim or distortion lookups).
  Past the caps a new one-shot is dropped (loops and projectiles always start), and so is a one-shot whose prefab
  loads more than 0.6 s late; a one-shot nobody stops ends after its authored duration, a looping prefab nobody owns
  after 8 s at the latest, and an OnPlayEmitter's looping effect with the effect that played it; finished instances
  are pooled per prefab (up to its `_preloadCnt`, at most 12).
- **Setting.** 设置「官方特效」 (`officialFx`: auto / off / lite / full; `tier.js resolveOfficialFx`: auto is 完整 on a
  desktop and 精简 on a touch device) shows only when the served list names effects. The files are the server owner's
  extraction (`tools/local-extract`), served to every player of that server: a remote player sees the host's effects,
  whatever client they have. The effects draw on the 3D board with WebGL2 only; the 2D board and the simplified board
  keep the procedural effects. A tier switch clears the effects; the skill loops that should run start again quietly.
- **Plugin effects** (0.3.1, [§34.18](../history/0.3.1.md#3418-plugin-operator-effects)). Explicit `fx.unit` requires
  an exact index key for both skills and attack/talent wiring; a miss skips `fx.skills` and keeps the old fallback.
  [ASSUMED] Borrowed talents use the borrower's equipped indices and active module. Author flipbooks draw on both
  boards; compiled prefabs remain 3D-only. The browser rechecks unit ownership and prefab bodies before merge.
  [ASSUMED] Only an identified source whose custom hit draws replaces that damage spark: ranged arrivals are
  estimated and cannot claim source-less damage on the target. Owner/target death cancels pending arrivals.
  Replacing the visual set or destroying the player releases flipbook base textures after their sprites.
- **Dev.** `public/dev/fx-viewer.html` plays any effect key (`?key=`, on a unit's mount points with `&unit=`, turned as
  the wiring turns it for its spawn location;
  `?attack=<unit id>` repeats that unit's attack from index.json through the wiring; `?skilldemo=<unit id>&s=<slot>`
  cycles its skill through the wiring — on, an attack a second, off — with `&instant=1`, `&passive=1`, `&charge=<n>`,
  `&ready=1`, `&hits=<n>` (damage events per blow: a MultiHit attack's groups); an enemy's opens its window with the
  snapshot's SKILL anim and the 'cast' slot, `&block=1` for its combat, `&form=<form>` for a form's mode (skillCmd also
  drives talents: spawn, hp, flags, form, kitfx); `&tier=`,
  `&stress=<loops>,<hits per s>`); `public/dev/battle-perf.html` takes `&fx=off|lite|full|auto`
  and `tools/perfbench.mjs --fx`; `tools/vfx-skill-coverage.mjs` prints the roster's plan coverage and what the battle
  view plays of it.

### The regulation shop canvas (§37.240)

A regulation shop may be painted on a canvas instead of the DOM shop bar (`public/js/ui/shop/` + `public/js/render/shop/`).
The gate is a capability, not a flag: `ui/shop/gate.js shopCapability` requires an `OFFICIAL_THEMES` id whose installed
local group carries `prefabs.json`, `card.json` and `shop.json`, and `shopWebglGate` then requires a ready preload only: a spectator seat has no `m.private` and gets no shop at all, while a stand-in or
DIY row renders like any other card (the model composes its record); a seat that may not buy (`ROUND_START`, 已准备, `SP_DRAFT`,
a pending personal choice or plugin offer) still mounts the canvas, but `ShopCanvas` publishes `locked: !editable`: the cards take the prefab's
`disable_matte` and `aria-disabled`, and a tap opens the detail instead of arming (the panel is not folded into `state_disable`);
a promotion or special reward keeps the canvas and
draws every `offer.slots` card at price 0 in the same row instead (a 6-slot offer grows the row, a 2/3-slot offer keeps
the last positions, the item slot is hidden; 稍后 returns to the normal row, and the in-canvas control then names the
pending offer — 选择{title} (选择晋升奖励 / 选择定向投放 / 选择见者有份 / 选择寻呼模块 / 选择松果 / 选择特殊招募 /
选择装备补给): the seven known names are six glyphs at most in zh, while any other title (a plugin's or a custom
strategy's) names the offer too, and the prefab's `bestFit` shrinks the face to the pill as the other
languages' templates do (en drops the verb). The hotspot's aria-label carries the offer's title in both states
(including 稍后), and no separate header strip is drawn on the canvas. Card marks (skill badge,
替补 / 自选, owned-copy pips, 可晋升) are a DOM overlay inside the card hotspot, in the DOM shop's own wording and
colours: they follow the card box every frame, keep their `title` tooltips, enter the card's accessible name, and
grow to the right so the four languages fit. Positions are the owner's PSD percentages of the visible card box
(156 × 200 design units) converted to the overlay's own box — the card prefab's root, 157 × 207 — with
`x' = (0.5 + x·156)/157` and `y' = y·200/207`, and 设置 → 外观 has three switches (`shopMarkSkill`, `shopMarkStandIn`,
`shopMarkProgress` — 可晋升 and the owned-copy pips share the last — all on by default). The marks never take the two
taps or the right-click detail away. A folded shop folds the reward control away with refresh/freeze; 设置 → 操作 → 折叠商店时保留奖励按钮
(default off) keeps a copy of the same prefab pill on the folded tab while an offer is pending, and clicking it
unfolds and shows the reward row.
No config value takes part; choosing a theme without the documents is the rollback, and `ShopBar` is unchanged.
`ui/prefab/shopDocs.js` reads the three documents from that group (an imported official pack's documents come from
its stored bytes — the page's `connect-src 'self'` forbids fetching a blob) and `ui/shop/adapter/model.js` turns
`m.private` into the render model; the canvas only paints it. The row clock is the server's
`shop.refreshSeq`: the slots clip plays when it changes (not on the first frame, nor on a purchase, freeze, price or level
change); a push without the field (an older server) falls back to a client counter over `shopSignature`. A failed mount, update or
WebGL context falls back to `ShopBar` once: `ShopCanvas` reports the failure and stops pushing. The runtime and the theme's
`@font-face` sheet are preloaded only for a seat that can own a shop (`seatHasShop = !!priv && alive`): a spectator seat and an
eliminated seat install nothing, and the sheet is removed when the seat or the match ends (a later mount installs it again);
the canvas itself still mounts by `showShop`'s phase condition. The operator cards'
portraits follow the shop owner's outfit through the model's `ownerSkin` resolver, the same selection the DOM card's
`OperatorImage` reads (§37.240). Fonts come from the manifest's `fonts` group — an optional local-extract group like
`ui/cursor` (a full extraction attempts it; a missing install or a pinned-byte mismatch only warns, and an absent key
is not stale) — only the families the documents draw are awaited, and a missing face falls back like the DOM shop
bar's text (a packaged host drops the group and draws with the system stack). Mobile / touch and desktop Firefox have
no dedicated check and are not a support promise.

---

## 10. Client UI (screens & components)

Look & feel: research 06 §11–§12 (near-black green-grey panels, mint `#4ed8af` accents, gold prices, bracket frames, hexagon badges, bond discs, 7-segment countdown). Fonts: Noto Sans SC (Google Fonts with local fallback), Bender/Novecento self-hosted for numerals and Latin micro-labels.

Screens: **Title** (season art backdrop, 开始 → nickname), **Lobby** (laid out like the event's entry, PR #643 split 6: the official entry backdrop `entry/entry_bkg_01` / `entry_bkg_02` and emblem `entry/season_logo` in radar rings — a dark field and the title's dot emblem without the art pack —, or one of the generated 大厅场景 (霜原 / 烬野 / 静默, `ui/hubBackdrop.js`, original drawings) and the player's own picture / video over it with its 暗度 (大厅背景与音乐 — the same dialog sets the player's own lobby music via `ui/lobbyMusic.js`; the files stay in this browser's IndexedDB and play through `media-src 'self' blob:`) —, the 成就统计 card — the lobby's statistics entry, the top bar has no 统计数据 chip (the maintainer's decision of 2026-10-21) — (a dusk scene with the emblem, the official trophy medal `medalIcon/*` and count — the same trophy number as 统计数据's 获得奖杯 — and the LV, counted from this browser's records as the settlement counts it; read without writing, again whenever 统计数据 closes; it opens the 成就统计 window — `screens/stats.js` AchievementDialog, a `Modal` under an orange banner with the profile, bond and strategy records of this browser, no gameplay-plugin match in its peak or strategy marks (`ui/stats.js` achievementRecords, also 统计数据's unless 含插件对局), loading chess / items / backups for the lineup, 查看完整统计 → 统计数据; on screens ≤ 520 px tall, where the left column gives way, a 成就统计 plate under the right column's two opens it [ASSUMED: remake layout]), the 密钥加入 tile (a remake shortcut to 选择同盟方式 [ASSUMED]) and 作战提示 at the left, the light S.W.E.E.P.报告 / 干员调配 plates at the right, the 独立模拟 / 同盟模拟 entries at the bottom right (the cards follow 文字大小 as a whole — 2.3 × 1.34 `--t`, the icon .42 `--t`, the names .3 `--t` wrapping between words (Korean between words only, `word-break: keep-all`), the text below the icon (the card's top padding; on a short screen the decorative line beside it, .44rem), both cards one height; Japanese never starting a line with a small kana or ー (`line-break: strict`); on a short screen the entries are at least 128 px wide and their text is its 中 size plus a pixel a step (`--t-step`, theme.css); a plate's label wraps beside its glyph rather than an ellipsis; the title follows 文字大小 while it fits on one line clear of the side columns [ASSUMED: the sizes, §35.18 text-fit review and its review]); 独立模拟 opens 选择模拟协议 — a full-screen `Modal`: the selected difficulty's scene and brief at the left (`ui/protocolScene.js`: the official `modeChoice/*_rhodes_island` picture as an SVG `<image>`; around it original drawings [ASSUMED: no official source] — a survey grid, two squares of defenders (more with the difficulty, decoration only), a cable with a light running down it, a callout; the drawn hull when the picture fails to load; it comes up dark, then in the new colour, on each change), the four difficulty cards down the right (a 5.6rem column, at least 300 px [ASSUMED]; the chosen one slides out with the 已选定 stamp; where they do not fit their column — 大 / 特大, a small window, a long language — they drop their descriptions, then show their names only, the brief adding the chosen difficulty's effects and rounds: `pickCardFit`, `data-fit` [ASSUMED]), the test-room box in test mode, 开始独立模拟 —; 同盟模拟 (or 密钥加入) opens 选择同盟方式 — a full-screen `Modal`: a radar (original drawing, `ui/matchFlow.js`; its read-outs hold still with reduced motion) with 玩法说明, the 创建同盟 card, which creates the room at once at the remembered difficulty, changed by the host in the room (the event's 联合模拟, research 06 §3.2; the maintainer's decision of 2026-10-21 — `room.create` without a difficulty also starts at 标准, server/lobby.js `DEFAULT_DIFFICULTY` [ASSUMED]), the test-room box under it in test mode, and the 加入同盟 card: the key field (the project's `TextField`: IME-safe Enter, the normalised key written back, no length cap before `normalizeCode`, so a long pasted invite link keeps its key; its placeholder the field's name 同盟密钥 on a short screen and wherever the whole 输入同盟密钥 / 粘贴邀请链接 does not fit the field — `TextField placeholderShort`) with 观战, the recent keys, which only fill it, 加入同盟; the difficulty is remembered (`sp.pref.lobby.difficulty`: 独立模拟's pick and the host's room pick once the server took it); 转场 (PR #643): the hub and both dialogs come up from black, their panels sliding in one after another, and the 已选定 ring is drawn on each pick — none with reduced motion; a 设置 button left of 玩法说明 opens the title screen's settings dialog, GitHub #238; the S.W.E.E.P. plate opens the read-only **S.W.E.E.P.报告** — `screens/sweep.js`, a full-screen `Modal`: 盟约报告 / 策略报告 / 敌方资料 after the event's report screen, and the enemy codex whose per-stat letter grades are the official handbook bands, factions.json `handbookLevels` from enemy_handbook_table `levelInfoList`, the enemy's own number beside each), **Room** (laid out like the event's room: 4 tall seat cards — P#, 创建者, the ready state at the bottom, the name plate under the card; a doctor's card shows its 名片干员 portrait: the player's pick from 更换立绘 on one's own card (the project's `Modal`: search, rarity tabs, 默认, its tiles in one's own outfits, at least 6.6em of the names' font so the names wrap whole; a pref — `ui/seatArt.js cardStore` — sent as `room.card` by `ui/loadoutSync.js installCardSync`, which retries RATE / TIMEOUT / OFFLINE, and which the room sees as `room.state.seats[].card`) [ASSUMED: a pick kept in this browser stands in for the event's account assistant, 名片形象], else one of the 5★/6★ operators chosen by the player id, the same on every client (`ui/seatArt.js`) [ASSUMED: a remake rule]; the portrait wears the player's outfit (the maintainer's decision 4 of 2026-10-21, docs/SKINS.md: one's own card this browser's choice at once, another doctor's the map that seat published — `room.state.seats[].skins` — unless 「显示其他玩家的皮肤」 is off, the default art when this page lacks the appearance; `ui/seatArt.js seatCardSkin`, also on the draft's name cards); without the art pack the avatar frame; the card's text in flow — the badge, 更换立绘 and the tags at the top, the operator's name and the state at the bottom —, wrapping (Korean between words only, `word-break: keep-all`), capped on a short screen at their 中 size plus half a pixel a step above it (`--t-step`, theme.css), the avatar frame (2rem at 小, less as the text grows) shrinking first; the 连接中断 band in flow, hidden on a short screen where the state says it, as is a modded room's 插件内容就绪 tag and your plate's 你 tag (the corner mark says it, `role="img"` named 你 for screen readers); the state as wide as the card (it takes the art's side padding back); Japanese never starting a line with a small kana or ー (`line-break: strict`), and no last line of a single character where a line above can give it one (`text-wrap: pretty` on the paragraphs — the room's status line, 独立模拟's briefing, the hub's tips, 选择模拟协议's description and hint —, `pretty` on 选择模拟协议's big button label too, which grows with it, while the room's big button wraps plainly, since Safari's `pretty` broke its Japanese 「シミュレー|ション開始」 inside the word; `balance` on the short labels — 添加 AI 队友, 等待博士加入, the picker's names —, since WebKit's `pretty` adds lines to short labels; `balance`: Chrome 114+, Safari 17.5+, Firefox 121+; `pretty`: Chrome 117+, Safari 26+, Firefox wraps as before; Japanese strict in every dialog too, and Japanese phrase breaks — `word-break: auto-phrase`, Chrome 119+ — on 添加 AI 队友 and 选择同盟方式's note); on a phone an AI teammate's plate drops the name's 「AI·」 prefix (the avatar's badge and the AI 队友 tag say it) and English 「Copy」 sits higher in its button above 中 (2 px at 特大); 独立模拟's card 2.7 × `--t`, on a short screen at most 3.4rem as a co-op one, its briefing there up to `min(11rem, 62vw)` and tighter above 中 so it does not scroll, the difficulty's code in its title on one line [ASSUMED: the order and caps, §35.18 text-fit review and its reviews]; an empty seat: 邀请 (copies the key) and the host's 添加 AI 队友 (it wraps); the host's 移出 / 移除 AI 队友 at a card's top right —, the 同盟密钥 with 复制 / the link and 干员调配 at the top right, the bottom: the ready count and status, the difficulty pill and ⚙ 同盟设置 — the room's settings, since a co-op room is created before its difficulty is chosen: the host's pill (or ⚙'s 模拟难度 row) opens 选择模拟协议 with 确认, which sends `room.setDifficulty` and closes only once the server took it, its hint giving the server's rules (the other doctors ready again; a plugin mode is left); ⚙ lists the 模拟难度 and the co-op 「AI 队友最后选择」 switch (host, off by default); the others open both read-only (the cards disabled, 由创建者选择 / 由创建者设置) and get a toast when the host changes the difficulty [ASSUMED: a remake aid] —, the big 开始模拟 / 准备就绪 button (its label wraps onto a second line and the button grows rather than cutting it — its own rules in `css/screens/room.css`, 18–20 px on a short screen at 小 / 中 and a pixel more a step above [ASSUMED] —; never squeezed by the status line beside it, a spectator's 观战中 with its eye in the mark's place; a disabled reason in the project's Tooltip; ⚙ takes the event's 快速搜寻 place — matchmaking is dropped, PR #643 keep / drop list of 2026-10-15; a plugin mode shows as an orange chip beside the mode name); the same 设置 button; 转场 (PR #643, [ASSUMED]: the design and timings are the PR's, not a recording of the event): the room comes up from black, the seats rise one after another, and a seat that turns ready (or an AI teammate added while the room is open) flashes once — `ui/transitions.js` useRise, none with reduced motion), **Briefing** (INFO_CHECK, laid out like the event's, PR #643, video 6:29–7:51: a step header — exit and ping, the difficulty, 1/2 确认本局信息 — over one column of sections that come up one after another: 本局遭遇敌方 (the boss art, name, final-assault round, abilities, the stage and the special enemies with icon, name and description — the shared `ui/matchEnemies.js` block, §35.6; the name under each icon and the description in PR #828's Tooltip — hover, keyboard focus on the icon (focusable, named by the type, `aria-describedby` an `.sr-only` copy of the text) or a long press (≥ 450 ms) on touch, with a 10 px floor on phones —, the maintainer's decision of 2026-10-22 (decision 8 of 2026-10-21, variant (b)); [ASSUMED] the layout, no official screenshot of the screen), 核心盟约, 附加盟约 with the legend, 本局禁用干员; 已就绪 x/4 (no colon, research 06 §4.1) and 准备就绪 at the bottom; the setup reroll strip when it applies), **Band draft** (2/2 选择策略: the step header with 本局信息 beside the difficulty and the turn line at the right — 👆 请选择策略 with 跳过选择 / 无法跳过, X 正在选择策略… with an hourglass, 策略选择完成 · 正在进入模拟…; the order as name cards — the doctor's 名片干员 art from `ui/seatArt.js`, the avatar, the best trophy medal of this browser, the state box, a ✓ that flashes in on a pick; a 4-wide wall of strategy portraits with 已被选择 / SELECTED and the official orange corner badge (`statistics/strategyBadge`) on a strategy with its `bands.victorCount` of clears — `ui/stats.js` strategyBadgeIds, the stats page's rule, via `bandDraft.js` draftRecords, read in an idle callback after the screen is up — and 已通过模拟 N 次 in the detail pane [ASSUMED: local records in place of account data]; a tap opens the detail pane from the right — the order narrows —, 确认选择; after the own pick 已选定策略 replaces the wall; the official 请选择策略 band (`ui/turnBanner.js`) with the 轮到你 sound when the pick becomes the player's, co-op and solo alike (the maintainer's decision of 2026-10-21; [ASSUMED] for solo, the footage shows co-op turns only), once its art is in — the sprites are fetched as a room is entered (`main.js warmGameData`), the match screen opens and the draft mounts; a turn whose art is still loading plays the band as soon as it arrives (it never takes a click), up to 5 s (`TURN_BANNER_LATE_MS`, [ASSUMED]) after the turn began; 本局信息 opens the briefing's leader (name, abilities and final-assault round), battlefield, special enemies (icon, name and description), bond rows, legend and banned operators again in a read-only dialog — shared `ui/matchEnemies.js` and `ui/matchInfo.js` blocks, §21.28, §35.6; when the draft is over the screen stays `DRAFT_HOLD_MS` 0.7 s on 已选定策略 from the last draft snapshot — `gameLogic/draft.js` heldDraftPub —, inert, and goes to black), **协议启动！** (BATTLE_CHECK: the official battleReady/* boot screen as in the event's footage, video 7:43.3–7:46 — the Rhodes Island ship builds up near white out of the screen, shrinks into the ring as it darkens (transform and opacity only, so it stays smooth while the match screen sets up under it), the panel comes with a teal wash, the cards per doctor open out from their avatars with lines into the ship, 协议启动！ settles from large, 正在连接… last (in by 2.1 s); shown from the match screen's first frame and at least `BOOT_MIN_MS` 2.3 s — once its sprites are loaded, else the 协议启动 banner; `ui/protocolBoot.js`. The held draft and this minimum together are the official 3 s BATTLE_CHECK (activity_table enterStepList 协议启动 time 3, `timers.battleCheck`; the maintainer's decision of 2026-10-21), so it starts to leave as 回合开始 begins and the round-1 plate comes in under its 350 ms fade, inside 回合开始's 2 s — [ASSUMED] the 0.7 / 2.3 s split; PR #643 held 1.6 s + at least 3 s off the footage, where the event's client presumably also loads the battle behind 协议启动！), **Game** (Pixi field + DOM HUD: top bar laid out like the event's (PR #643 / #827, §35.18, video 8:01: [🔍] and [🔍▶▶] in bracket frames, + marks, one long band with 回合 N — the number flips on a change — on its left half and the LP tower on its right half — white in a normal round, never over the pending-leak red of GitHub #479 —, the phase capsule as a bevelled plate in the middle with its scenes kept on the pill inside it, and the official deco type above — `hudPanel/frame_deco_txt1` / `txt3` RHODES ISLAND TERMINAL SERVICE over the halves, `frame_deco_txt2` STRONGHOLD PROTOCOL over the plate, aria-hidden, the same words as text without the art pack — a text that gives way under 768 px, where it is wider than the narrowed band — (`ui/hud.js` DecoType); [ASSUMED] the deco placement, the colours, the flip and the second + mark, and the CSS frames, halves, round chip and plate standing in for the unpainted hudPanel `bg_check_btn` / `frame_mid_normal` / `frame_mid_boss` / `bg_round`; under 768 px the halves shrink to their content so a boss round's capsule clears the corners; the HUD waits hidden only while 协议启动！ shows and comes in as soon as it leaves — the plate drops in, the band opens to both sides, the frames slide out, the corners, the team column and the shop follow, ~1.2 s, order and timings [ASSUMED] —, `screens/game.js` hudIn; a capsule scene due meanwhile waits for it, so the round-1 回合开始 kettles and plate play over the visible bar (the maintainer's decision of 2026-10-21); never held behind a plugin window, none with reduced motion) with round/phase capsule (the kill counter reads 已解决 / the round's own enemies: a leak counts, a split child or summon is in neither number, §14; at each phase change the capsule plays a 2–3 s scene of the official hudPanel/trans_* sprites — kettles at 回合开始, the robot meeting the enemy at 作战 / 联防 — none with reduced motion or without the art pack, `ui/hud.js` capsuleFxKind)/LP (live during the own battle, §17.5)/timer/ready, and beside the latency a 观战席 capsule (eye + count, a roster with the host's ✕) while the room has spectators (GitHub #120); bond strip + popups; left team panel with LP/status/emote bubbles, click to watch (a boss round frames the viewer's pair in green, §15); bottom shop bar (level card, 3–5 chess cards — a slot the upgrade just opened is a bare frame until the next refresh, GitHub #332 —, item card, funds, refresh, freeze, collapse; 准备就绪 folds it and cancelling unfolds it, GitHub #138; picking up a piece on the own prep board — 部署干员 / 装备 / reposition, and a legal drop's direction wheel — folds it and zooms to the shop-collapsed prep camera for the interaction's duration, then restores the player's own fold state (the drag never writes it), GitHub #602); detail panel on click/hover (header with bonds, then 特质 — the operator's own effect — right under it, 特性, stats (live: the battle's own numbers / the start-of-battle ones in prep, §18.5), skill, module, equipped items, talents: §17.5); enemy preview drawer (next round enemies with counts, factions; its 本局信息 tab lists the briefing's disabled bonds and banned operators, §21.28); 机变 overlay (the official 悬赏决策 look, the event's video 9:59 – 10:16: the header 「name | description」 over the timing line, the player deciding or 当前轮到你决策 and the countdown at the right — the pick order is no list of its own but a ✓ (picked) / ••• (deciding) on the team panel's portraits, `choiceOverlay.js spMarks`; the official card: a charcoal card in a light frame, framed icon + name, the effect text — data `descRaw` — under it, the taker's round avatar on the top-right corner, a taken card flat grey; two taps — the armed card in a white frame with a ☑ 确认选择 strip, §18.2, §20.7; when a shared draft's pick comes round to the player, and as a solo draft opens (the maintainer's decision of 2026-10-22, decision 7 extended; [ASSUMED] for solo), the official 轮到你选 disc — effectChoose/* sprites, `ui/turnPopup.js` — pops over it for 1.2 s with the 轮到你 sound, after the round plate and the 机变阶段 banner when a draft opens on the player's turn (the wait restarts as each mounts: at most 2 s for the plate, 1.8 s for the banner; [ASSUMED] the order and the bounds), none without the art pack or with reduced motion); merge reward overlay (the promotion reward, or a special offer — 凯瑟琳's 定向投放 … — as item / chess cards under its source's label, with the count of offers queued behind it, §21.2); phase banners, and the official round plate at 回合开始 (`ui/matchPopups.js`, the `roundStartDialog` sprites: the robot · 回合 NN · 获得 +N, the income as m.private.funds rose since the phase before; a watcher — eliminated or a spectator seat — gets 观战中 under it and no 获得, GitHub #236; the 剩余 N 回合 strip from three rounds before the final assault; inside 回合开始's 2 s — in round 1 it comes in as 协议启动！ starts to leave, with the HUD's entry, never over the hidden top bar) and, for 联防, the same plate in orange with the official 联防 faces (`hudPanel/trans_coop4` / `trans_coop3`) and the banner's words; and, once their official art is in, 最终攻势 opens with the merged-LP plate and 隐秘核心 with 隐秘核心已解锁, and the run's end (击败了全部领袖！ / 未能击破隐秘核心 / 模拟中断) shows inside the server's pause before RESULT, never delaying it (`ui/bossPlates.js`); the round's result box at SETTLE (the official 「作战结束」 + 「全员无伤！」 / 「生命值减少 −N」 for the viewer's own LP — after a 联防 the server's charge, `m.public.uniteResult.losses` — with the matching BATTLEOVER sound; none in the boss rounds or for a viewer not in the round; GitHub #235, PR #112); ticker (by broadcast priority, highest first; a leader-damage line plays only in its round and a player's newer one replaces the older, §21.10); toasts; the 协议已失效 dialog when the player's own LP runs out while the team plays on (the project's Modal over the official map, an original pixel face — no sprite exists —, 继续观战 / 离开模拟; `ui/downedPlate.js`); emote wheel; settings (volume, quality, show damage numbers, the optional ammo count)), **Result** (the official settlement flow in the official `settle/*` art, each sprite with a text / CSS fallback, `screens/settle.js`: a radar intro; 个人战报 — the viewer's own outcome (模拟完成 / 模拟中断), rounds, leader medals, the ten lineup slots, bonds, trophies and the level settlement against the official 60 cumulative 卫戍认证 levels (`config.rewards.milestones`) with 每日防卫目标 (`config.rewards.daily`), counted from this device's official records [ASSUMED]; 同盟 — a card per seat, the team's rounds, time and date, the 「非官方」 mark and the `result.tab` plugin slot, 数据详情 = the full report `screens/result.js ResultView` (victory/defeat, rounds, per-player lineup, stats, titles), back to room; a spectator opens on 同盟).

In narrow desktop windows (width ≤ 900 px, height > 520 px), the hub's simulation descriptions wrap in full; both
reserve at least two lines to keep the cards aligned ([ASSUMED] layout, §35.60). Phones keep the short descriptions
specified above.

**Data readiness.** `data.js useData` subscribes and starts its loads, then schedules a render to re-read their
statuses: a warm-up that settles between the initial render and the subscription must not leave a resumed match on
正在载入模拟数据… (§35.59). Later settlements notify the same subscription.
S.W.E.E.P. also waits for the selected official version to match the checked set on the page: settled files can still
belong to the previous version while the new set downloads. During that interval it shows 正在读取报告…; a failed
version check shows 版本数据校验失败 and 重试 (§35.112).

**S.W.E.E.P. animation independence (§35.113).** The report, enemy codex, their detail panels and their Modal veils
show content immediately, with no opacity entry animation. Paused or disabled animations must leave the report,
its loading/error state, all tiles and newly selected details visible. Ready-data notifications keep the mounted
report and detail nodes; an ordinary update must not restart entry effects. The decorative mist may drift without
affecting content visibility; reduced motion stops it and the tile hover transitions. Other screens' entry effects
are inventoried in §35.113; this fix changes only S.W.E.E.P.

The shared overlay cover hides the lobby under the report while it is open (see §37.413).

**Overlays and GPU tile memory (§37.413).** A phone or tablet gives the page a fixed budget of GPU tile memory (Chrome
on Android: at most 256 MB, less under memory pressure, and the same for a tablet's 2.3× the pixels of a phone); a
composited layer that gets no tiles stays blank or flickers while the DOM is right. Every overlay registers with
`ui/cover.js`: every Modal through `useDialogFocus` (`cover` 'dim' by default; 'full' for a dialog that fills the screen
with an opaque veil — S.W.E.E.P. and its codex, 选择模拟协议, 请选择模拟难度, 选择同盟方式), the theme screen ('full'),
干员调配 and 统计数据 ('full', `useCover`) and 玩法说明 ('dim'). Under the topmost full overlay everything else under
`.app-root` that it covers gets `data-covered` (visibility hidden, no transitions inside; layout and state are kept). While any overlay is
open every endless CSS animation outside the overlays gets `data-held` (animation none — a paused animation keeps its
GPU layer; its transform and opacity are kept inline unless a script owns them) and resumes at the time it was held when
the last overlay closes; JS loops listen (`onCoverChange`: the 盟约 scene holds and its cycle clock waits). While an
overlay is open `.app-root`'s children are watched, so a route screen mounted under it is covered and held at once;
`useDialogFocus` reads the focus before it registers and gives it back after the cover is gone. The toasts, the connection banner, the trusted-plugin banner, the floating
version vote and the tooltip layer are never covered (`COVER_KEEP`; a plugin's element can opt in with `data-cover-keep`). The always-on
backdrops stay small: 规程's turning rays are the visible disc only and hold still on touch devices, the 盟约 scene keeps
`will-change` only while it fades (`data-still`), `.app-bg` is not drawn under a screen that paints all of itself (the
lobby, the settlement, a match on the opaque 3D field), and touch devices draw no backdrop blur. `overlay-cover.e2e`
checks covered / held / restored and the layer budgets at 1280×854 × 2.5 with touch.

The room footer's version and difficulty pills share their height, padding, font size and radius, including the
short-screen text rules. The version's Tooltip wrapper carries the footer height so the child's percentage height
resolves correctly. [ASSUMED] The existing book glyph denotes the archived event period, also in the lobby switch
and room settings; the lobby retains its own top-bar sizing (§35.111).

Strategy-draft match information (§35.6): the read-only modal reuses the briefing's announced leader,
battlefield and special enemy blocks alongside the existing bonds and banned operators. Its body scrolls within
the viewport while the close button and turn status stay in view. The selected strategy is preserved, the turn
countdown keeps running, and a turn change closes the dialog. Background strategy controls become available
again after closing; the modal interaction is unchanged.

Settlement layout (§35.1, #745): preserve #698's official art and positions. Both translated outcome headings fit
inside bounded boxes; button backgrounds/inset decoration are missing-or-failed-sprite fallbacks only (keyboard
focus remains visible). Each of the two equipment slots constrains its icon with `object-fit: contain`.
The 下一步 button maps the face of its 297×86 art (rows 1–68, columns 1–268) onto its box; label and icon use layout rem, with the label registered as a text-size exception (§35.94).
[ASSUMED] Browser title budgets and uniform shrinking accommodate translation and text-size expansion; they are
not measurements of the official client.

盟约栏支持「收起／展开盟约」（GitHub #142）：收起时隐藏完整列表并关闭由列表打开的浮层，让原图标区域的指针事件到达棋盘，只保留至少 44×44 CSS px 的恢复按钮。折叠状态在本局阶段变化、观看队友时保留；展开后仍按当前观看对象显示最新盟约。按钮支持 Enter / Space，聚焦按钮时 Space 不触发准备或暂停。

A bond the mode never activates (标准: official `inactiveBondIdList`) reads 本局禁用 on shop / reward cards (struck through), detail chips and the popup — no 在场 count, no 当前效果 (§21.7); a strategy built around one carries a 本局禁用 tag and note in the strategy draft and stays selectable (bands.json `bondIds`, §21.26).

The strategy draft enables skip only on the viewer's turn, with quota left and another unpicked player to pass to.
The order list retains finished players for display; they do not keep the last player's skip button enabled.

Interactions (research 09 §1.2 / §5, which supersede the first draft): shop card, upgrade and 机变 card are two-tap (select → confirm, §18.2) — a tap anywhere on the card, its confirm strip included, is the card's tap (shop cards have no ⓘ corner; the armed bar sits above the detail card; a shop card that cannot be bought right now opens its detail on tap, §20.7); a press / drop goes by the tile under the pointer (§18.1); drag bench↔board — over a legal tile the dragged unit stands on it, as in the official deploy drag, held under the pointer elsewhere (§27.62); a legal board drop (also onto the piece's own tile) opens the 4-direction deploy wheel (swipe UP/RIGHT/DOWN/LEFT with the rotated range striped orange; release in the centre, ✕ 点击取消 or Esc cancels); tap a unit's tile ⇒ underframe with **出售 +N** (and **撤退** on the board; items/Arts in the hand / temp: **销毁** — equipped items are locked, §6.2) plus its rotated range — the range follows the open detail card (`screens/game/range.js inspectRange`, GitHub PR #281): an own board piece in prep, and in battle or on a scouted board any ally operator / summon on the field with its current range (the live stats' `range` and `dir`, the snapshot's tile), never an enemy or a bench unit (UnitInfo `area` hand / temp); drag, the wheel and the pen hide it; no drag-to-sell; drag an item onto a unit's tile ⇒ equip that unit (both slots used ⇒ the replace dialog `ui/equipReplace.js` shows the incoming and the two equipped items; the player picks the one to replace — it is destroyed — `g.equip replaceUid`; cancel changes nothing); Arts are dropped on a tile and get the direction step; right-click or long-press ⇒ detail (or a tap on a shop card while the bar is locked); keyboard shortcuts — the defaults, which each player rebinds in 设置 → 快捷键 (`ui/gameLogic/shortcuts.js`, saved with the settings; §25.15) — `W` buy the hovered shop card directly (operators and items, no click; empty/sold slots and reward choices do nothing; existing funds/bench checks apply; §32.14.22), `R` refresh, `F` freeze, `D` level-up, `Q` retreat / `X` sell the selected own operator, or the operator under the pointer when nothing is selected (selection takes priority even over a different hovered piece; no selection or valid hovered operator means no action; board operators can retreat; board, bench and temporary-bench operators can be sold; selected items and summons do nothing without falling back to hover; a right-click / long-press on another own piece clears the selection (the field press) and opens that piece's detail, so Q / X then follow the hover; §35.49 supersedes §32.14.22), `Space` ready (in a solo battle: pause / resume, §14 Solo pause); `Esc` closes (fixed); none acts while a text field has the focus or a dialog is open, nor while spectating, eliminated, watching another board, or on AI autopilot (暂离 or the server's autoplay). While a promotion reward or a special refresh replaces the shop row, W buys only a visible shop card and never a hidden slot or a reward card (§32.14.22). All actions optimistic-free: UI waits for server state (latency is small).

The owner's `prepMapChars` (外勤医疗's 预备干员-医疗, or another displayed map-character variant) are read-only
preparation views: tapping one opens its existing operator-style detail card and highlights its attack range from
its board-space position and facing, including on a mirrored boss half. They cannot be dragged, sold or retreated
from this preview. The inspection affordance does not make the preview a combat unit; the battle sim still creates
the selected variant at battle start (§30.22). A standing “模拟宝藏” (`enemy_9038_achest`) is the same kind of
read-only prep unit, in board coordinates, and that tile is not a legal deploy target.

Audio: autochess BGM per phase, UI SFX (buy/sell/refresh/level/merge/ready/timer), a prep piece's landing sound (its battle deploy sound, once per landing, in landing voices of its own that take over the oldest, §31.8), per-unit attack/hit SFX (throttled; an impact plays for a hostile attack's phys / arts / true damage only, never an operator's skill-mode file for a normal attack; each bank's own instance limit, pitch and delay — §34.25; a skill cue that reaches the client before its unit — the sim emits a deploy-tick cast ahead of the unit's `['spawn']` — is held and sounds once when the unit is tracked, `AudioManager.pendingSkill`, GitHub PR #292 by @LimitlessHPPK; entering a field late hands the sound the buffered `spawn` tuples only, `screens/game/early.js audioEarly`, so no old death, deploy or cast replays), boss music in R14/15. While the music is silent — muted, or the BGM volume at 0 — no BGM is downloaded: the track the screen wants is remembered, a different one still playing stops, and the wanted track is fetched once the music is audible again (`AudioManager.bgmSilent`; about 14 MB a match for a player who turned the music off).

A season's own table is `audio.seasons[<season>]` (docs/ASSETS.md "BGM"). A sub-version whose official `bgmEvent` banks differ from that season is `audio.seasons[<version id>]` (第三期下半 `act3autochess@V3_1_1`). `musicSeason` returns that id only when the loaded manifest has the table, otherwise the season, so an older manifest keeps the season keys. Resolution looks up the id, then the season, then the top-level 第二期 chain (`seasonSlot`). A boss the version-id table does not name does not borrow the season's other boss. 联防 with `unite: null` (第一期: escaped levels name no `bgmEvent`) keeps that round's 开战 track [ASSUMED]. Title, lobby, room, replay and settlement still choose the version by the same route branches (`musicVersion`). The lobby bank stays the activity's `sys.ON_ACTIVITY_LOADED.<season>` even for an id key.

---

## 13. Local-client art (optional, host-side)

Title-screen asset download (downstream request, 2026-10-14, PR #628): **下载完整素材** explicitly predownloads the server's
manifest-listed models, textures, audio and optional local art into the browser's HTTP cache. Show file progress,
bytes read, pause/resume and failed-file retry. Do not mark completion until every listed response is fully read;
missing server files remain visible failures. Closing the dialog pauses the queue. Cache eviction and refreshes
do not retain a permanent completion flag. The same dialog can import a local folder or zip. Only bytes whose
SHA-256 matches the served manifest are kept (a Spine model only as a whole group). They are stored in Cache
Storage and served by `public/sw.js` for hashed `/assets/`, `/fonts/` and `/media/` URLs alone. Import requires
HTTPS or localhost. Files already imported are not requested again. See [ASSETS.md](../ASSETS.md#player-initiated-predownload).

`tools/local-extract/extract.py` (Python: UnityPy + lz4 + Pillow; decodes Arknights' custom **LZ4AK** bundle compression via `aklz4.py`) extracts the art the web download does not include (some of it, most official HUD sprites among it, is on the public mirror too — §22.5) from a locally installed client (CrossOver Windows build or PlayCover iOS build) into `public/assets/local/**` and writes `data/local-assets.json` (`{ groups: { '<subdir>': { name: { path, w, h, kind } } } }`). Everything here is **optional**: clients must render correctly when the file or any entry is missing (fall back to the web assets / procedural art). The emotes and the guide pages below are on the public mirror too (§22.5): fetch-assets downloads them (data/assets.json `ui['emoticon/<dir>/<picId>']`, `ui['guide/<key>']`) and the client shows the local copy first, then that one (`data.js artUrls`); docs/DEPLOY.md §6 lists what still needs the client.
- `map/autochess/TX_autochessi_*` — the real autochess board atlas (`_D` diffuse 2048² with floor tiles, gold-framed high-ground plates, REINFORCEMENTS bench pads, EQUIPMENTS pads, crates, gates; `_N/_M/_E` normal/mask/emission; `common_D` device icons; `BG` backdrop). `map/autochesssand/*` — the textures and materials of the sand theme (the theme of nine of the eleven battlefield scenes, §15).
- `scene/<stageId>/` and `scene/tex/` — the official scene of a battlefield (§15 "Official battlefield scenes", DESIGN §30.21): `scene.json` (materials, key light, chunk records), `scene.bin` (the meshes in board space), the lightmap pages `lm<i>`, the reflection atlas `env`, and the materials' albedo, normal, metallic-gloss and emission textures shared by the scenes. Normal, metallic-gloss and emission WebP copies are lossless (emission is exported only when `_EMISSION` is on); albedo and lightmaps stay lossy. `env` stays PNG. Read from the scene bundles `scenes/activities/<season>/level_<stage>/…`, which the client carries only while the season runs: `extract.py --only scene` takes them from the client or from `--scenes <dir>` / `.cache/official-scenes/*` (`tools/local-extract/fetch_scenes.py` downloads them from the official CDN's in-season version). The 0.2.5 full release zip includes the extracted files when the maintainer extracted them before packaging; a lite zip and a source install may fetch and extract them (`node tools/setup.mjs --scenes`). The repository never stores the bundles or the extracted files.
- `ui/{common,battle,outer}/*` — every sprite of the three official autochess UI bundles (tier chips I–VI, bond disc rings, frames, banners, HUD pieces, badges, backgrounds, mode art).
- `emoticon/<dir>/<picId>.png` — the 36 official battle emotes, 6 themes (`shared/constants.js → EMOTE_THEMES / EMOTES`, `emoteArtPath`; data/emotes.json); also downloaded from the mirror (§22.5).
- `guide/autochess_{home,shop,handbook}_N.png` — the 19 official tutorial pages; stored squashed to 1024² — **display at 16:9** (the mirror copies too, §22.5). `extract.py` writes a WebP copy (lossy, quality 90) beside each page and the manifest lists the copy (`GUIDE_WEBP_MODE`; 25.6 MB → 4.2 MB); the viewer preloads only the next page (`ui/guide.js guidePreloadUrl`), not the previous one too.
- `projectiles/*` — battle projectile sprites.
- `spine/enemy/<id>/` — enemy models no web dump carries (灼热 / 炽焰源石虫, `extract.py ENEMY_SPINES`): manifest `enemies[id].spineLocal` (metadata from the committed `tools/assets/local-enemy-spines.json`); drawn instead of the tinted web alias when every file is listed (§21.14).
- `spine/token/<id>/` — token (summon) models no web dump carries (40: most 自选 summons, 凯瑟琳's 爬行号·防护单元, 凛御银灰's 风雪之眼; `extract.py TOKEN_SPINES`, the Front renderer's skeleton of each battle token prefab): manifest `tokens[id].spineLocal` (metadata from the committed `tools/assets/local-token-spines.json`); drawn instead of the avatar diamond when every file is listed (docs/ASSETS.md "Token models from the local client").
- `module/<TYPE>` — the official module (uniequip) TYPE icons (white glyphs; keys are the client's mixed-case file names, e.g. `PRI-X`, `mar-x`, `isw-a`), matched **case-insensitively** against a ModuleRecord's `typeName` by `assetUrls.moduleTypeIconUrl(local, typeName)` (Greek type letters map to the file's Latin letter: `ISW-α` → `isw-a`) — shown on the 干员调配 module cards / module info, the detail panel's 模组 row and the shop card's module tag; lettered tiles / type text without them.

---

## 15. Official 3D board scene (v2 visual target)

Findings (2026-09-28): 卫戍协议 levels have no scene bundle (`mapId` null; the official hot-update list contains none). The client **builds the board at runtime** from the stage grid using the map theme `arts/maps/map_autochess` (materials `MT_autochess` (albedo `TX_autochessi_D` 2048², normal `_N`, metallic/gloss `_M`, emission `_E`), `MT_autochess_common` (`common_D/_E`: device/gate icons), `MT_autochess_Transparent` (`Transparent_D/N/M/E`), `MT_autochessi_BG` (`TX_autochessi_BG`)), the background meshes `arts/maps/map_autochess/bkg_mesh.ab` (`S_Background_common`, `S_Background_shadow`) and `arts/maps/common/meshes/s_background_common.ab`, device meshes (`s_common_box_01` crate, `s_wind_device` blower, …), plus the standard gate/objective effects. The level's `options.configBlackBoard` carries the official camera framing (`default_pos_x/y`, `default_size`, `enemy_pos_x/y`, …).

Correction (2026-10-11, GitHub #532; PR #533 by @andrew05060414): the first finding above was made off season and is wrong. While a season runs, the official hot-update list carries **one prebuilt scene per battlefield** — `scenes/activities/act1autochess/level_act1autochess_m01…m07` and `scenes/activities/act2autochess/level_act2autochess_m01…m04` (each with `…/lightingdata.ab` and `…_lighting_settings.ab`; Android versions `25-11-21-15-21-44_ee1197`, `26-03-13-06-11-47_14fb99`, `26-04-13-12-31-42_e9b560`); the lists of 2026-09-13 and 2026-10-08 have none, and no 卫戍协议 level data either. The asset index of those versions (`<hash>.idx`: each bundle's dependencies) gives each scene's art: act1 m01–m07 and act2 m02 / m04 depend on `arts/maps/map_autochesssand` (m05 and act2 m04 also on `map_doss_shore`), act2 m01 on `map_lakegarden` + `map_syracuse_metro`, act2 m03 on `map_kxmr` + `map_lm_center`. **No battlefield scene depends on `arts/maps/map_autochess`** (the metal theme the procedural board below draws; in the current client the 矢量突破 scenes `act3break` use it). A scene holds the logic tiles (`(row,col)#tileKey` at anchor-local (col, row, −height), high ground 0.4), the art under `GraphicHolder` (static parts merged into "Combined Mesh (root: scene)" objects, lightmapped: Shadowmask mode, one directional key light), and three sub-graphics `HIDDEN@1…3` (`MapSubGraphicHolder`) that the game switches on: the left normal field, the right normal field and the boss field — the areas of `layout.js AREAS`.

Official battlefield scenes (`board3d/load.js loadScenePack`, `scene.js setScenePack`, `materials.js sceneMaterial`): when `data/local-assets.json` lists `scene/<stageId>`, the 3D board draws that scene instead of the procedural tiles, cliffs and background plane; the devices, gate / objective boxes, field edges and terrain overlays stay as below, and so do the device slabs — 射击台, 特制水上平台, 封印的地面 (`layout.js buckets.raised`, their sides reaching 0.08 under the scene's ground): they are runtime devices the scenes do not contain, while the scenes do model the 'h' high ground (act2 m01 / m02), which is not repeated (0.2.6, GitHub #569). The 射击台 is drawn as the official model on both boards when the local art has it (0.3.0, round 40, DESIGN §32.14.10): `trap_1106_achplat` of the 卫戍协议 device bundle `arts/maps/common/trap/trap_110.ab` (extracted to `mesh/trap_110`: the mesh at its prefab scale 0.01 — 1.05 tiles square, 0.465 high — its texture and its material), lit by `materials.js trapMaterial` (`Torappu/Scene/Trap/Shadow`: albedo × (`_Ambient` 0.895 + `_Diffuse` 0.197 · N·L) in display values, with an official scene's own key light; **[ASSUMED]** the formula, from the material's parameters, and no realtime shadow on the model); units stand on its top (`style.js TILE_H.platform` 0.465, on the 2D board too); without the model the slab of that height stays. The base part is always drawn; a `HIDDEN@n` part is drawn when its centre lies in one of the built areas. Chunks of those shown parts that share a material and a lightmap page are one mesh when the area is built (`load.js mergeSceneChunks`); water shares a mesh across pages because its shader has no lightmap. A switched-off part stays out of that mesh. Without the scene (not extracted, a load failure, an unknown `version`) the procedural metal board is drawn as before. The lit materials follow the official GLES program of `Torappu/Scene/StandardRealtimeShadow` (`shaders/standardrealtimeshadow.ab` of the in-season Android version, read 2026-10-12; `materials.js SCENE_LIGHT` has the formula): Unity's mobile Standard BRDF in display (gamma) values — the diffuse colour albedo × 0.779 · (1 − metallic) lit by the lightmap's baked light and by the key light · N·L · the baked shadow mask, the key light's specular highlight, and the reflection of the scene's default reflection cubemap by roughness and Fresnel (from 0.221), with N bent by the normal map, clamped to 1. The client is in gamma colour space: its PlayerSettings give gamma colour space (`m_ActiveColorSpace` 0) and an LDR camera, the scene's key light is Mixed / Shadowmask, and the lightmap pages are RGBM (`m_LightmapFormat` 2), which Unity reads there as 5 · A · RGB. Emission is added after that sum when `_EMISSION` is on and `emissionMap` loaded: `toDisplay(texture(_EmissionMap)) * _EmissionColor.rgb`, the same term at the end of `Torappu/Scene/StandardRealtimeShadow` and `Torappu/Scene/Standard` (Android `26-04-13-12-31-42_e9b560`, the normal set and the cutout set). A map without the keyword (`MT_Syracuse_metro_floor`) stays unlit. Not drawn: the units' realtime shadow map (`_ShadowStrength` scales only that one; the baked shadow is used whole), the vertex-colour blend (`_HG_VERTEX_COLOR_BLEND_ON`; **[ASSUMED]** read as a tile buried in sand that the client uncovers at run time by a rule not found yet — drawn as the program writes it, it covers every patterned tile of the field), the sky box, the map effects (`mapeff_*`) and the post-processing profile are not drawn. A chunk whose group is `inactive` — a GameObject the client saved disabled and that no MapSubGraphicHolder turns on (fog_1 / fog_2, the ±30 quads at the origin a later extract names `mapeff_survival_shadow_*`) — is never drawn, on the boss field as on the others (GitHub #918; **[ASSUMED]** the battle never enables that object for a phase); a `HIDDEN@n` part still follows the field. Water is described below (0.3.0, GitHub #549; DESIGN §32.14.6); crates cast no shadow on a scene. `SCENE_LIGHT` `direct` 1 and `indirect` 1 are the scene's own light values (no tuning); `scenes.py decode_rgbm` writes the pages as 5 · A · RGB / `lightRange` (3.0) and marks scene.json `lightEncoding: 'gamma'`; **[ASSUMED]** a scene extracted before that (no `lightEncoding`: pages in the earlier linear reading, range 8) still draws through an approximate read-back in the shader (`SCENE_LM_V1`: within a few percent, bright), exact only after it is extracted again. Correction (2026-10-12, DESIGN §32.14.2): 0.2.5 added the two terms in linear light with gains 0.8 / 0.4 tuned by eye, which came out about half as bright as the client; 0.2.6 set both gains to 1, still in linear light (GitHub #549, PR #554 by @xcdoge); the sum is now made in display values as the client does. Measured against 0.2.5 (sand of 战场 act2autochess_m02: 97 against the client's ≈ 183 of 255; with the client's sum 196, and 170 under the focus falloff kept below). `scenes.py` writes each scene's default reflection cubemap decoded as the atlas `env.png` (scene.json `env`: size, mips, range; RGBM read as 5 · A · RGB × the scene's reflection intensity, the client's own pre-filtered mips) and the materials' normal (`normal_rgb`, lossless WebP), metallic-gloss (lossless WebP) and, only when `_EMISSION` is on, emission map (lossless WebP, like the normal and metallic-gloss maps) to `scene/tex`; **[ASSUMED]** the tangent frame comes from screen-space derivatives, t along +u and b along +v, the bump's sign not checked against the client surface by surface (scene.bin has no tangents). A scene extracted before the atlas (no `env`) draws the plain sum albedo × (lightmap + key light · N·L · shadow), within about 10 % of the full formula. Measured on act2autochess_m02 (prep camera, 0–255; the client's screenshot in brackets, another framing): light stone tiles 186 (186), planks 203 (206), sand outside the field 164 under the focus falloff kept below (183). **[ASSUMED]** `SCENE_LIGHT.ambient` 0.5 (a mesh without a lightmap page); one reflection cubemap per scene, chosen at the board's anchor — the baked cubemap of the ReflectionProbe whose box holds the board at the probe's intensity (act2autochess_m01 / m03), else the scene's default reflection (scene.json `env.source`); a renderer outside the probe's box and the blend at its edge are not reproduced. The vertex-colour blend is, in that program, `mix(albedo, _BlendColor, smoothstep(_BlendRangeCtrl.x, _BlendRangeCtrl.y, colour.r) · _BlendStrength)` with the geometric normal — a tile buried in sand; it is not drawn because the meshes carry colour.r = 1 on tiles the client shows uncovered (which tiles the client uncovers, and when, is not known yet); the focus falloff outside the lit field rect also dims the scene (`uFocusDim` 0.72) — the client shows no such falloff, the owner chose to keep it (2026-10-12). Owner decision (2026-10-12): these extracted files belong to the 0.2.5 asset pack and may ship in the full release zip; a lite package or a source install may download and extract them on that machine. Missing extractor dependencies keep the metal board. The repository still never stores the official files.

**[ASSUMED]** Source-scene correction (maintainer decision, 2026-10-17; GitHub #684, DESIGN §34.24): extractor
version 4 drops only complete duplicate renderers, keeping the normal lightmap bake. Compare all submeshes,
oriented triangles, UV0, extra UV channels, colours, materials/textures and lightmap-independent renderer state;
world transforms, positions, normals and tangents must agree within an absolute `1e-6` float32-bake tolerance. Partial overlaps stay. A keeper
must cover the removed renderer's visibility (the same group or the always-visible base), so a lone hidden object
and separately switched groups remain. Prefer non-collapsed lightmap UVs, then base visibility, then static baking,
then the lower renderer id. Existing extracted scenes require re-extraction; mesh format version stays 1.

规程 arena (DESIGN §37.266): a 规程 level is one 36×55 arena — four player blocks (`sub_01`, 7×20), the 联防 board
(`sub_02`, 6×21) and two boss fields with their pens (`sub_03`, 13×21) — that the sim keeps composing into 盟约's 19×21
stage (`tools/versions/layouts.mjs composeRegulationStage`). The build also writes the arena itself (`stages.json`
`arena`, DATA §12; `regulationArena`), and extractor version 5 writes the three prefabs whole, one group each
(`regulation_scenes.py`, scene.json `layout: 'pieces'`). The client draws the one piece a view shows
(`render/arenaView.js arenaField`): the prep, normal and pen cameras a player block (hand row 7, equipment row 8, the road
rows 9–12 cols 0–10 — the sim's cells, tile for tile — and its preview pen **beside the road**, rows 8–12 cols 12–18),
联防 the `sub_02` board (rows 8–13), the boss, hidden and Final Assault prep cameras a boss field (rows 0–12, its pen
rows 7–11 cols 7–13). Outside the piece the grid is void; the arena devices standing on the piece move with it and keep
the stats of the stage's device of the same key; `config.enemy_place_rect` becomes the piece's pen rect, so
`render/pen.js` lays the preview out there and the pen camera fits it. `board3d/scene.js` draws only that piece's group,
shifted to its rows; a pieces scene with the composed stage, or a stage that names a piece with an older cut scene, falls
back to the procedural board. The view's field switches when the camera's kind does. **[ASSUMED]** seat s draws the
block whose `ownerSeat` is s (the blocks are the same piece; the renderer passes no seat, so the first block); the key
light is `sub_01`'s; the pen camera is fitted to the pen rect instead of the official `enemy_camera_param`.

规程「确认本局信息」的三维地图缩略图复用普通休整对应的 `sub_01` 场景区块。素材缺失或渲染失败时显示格子图，放大镜复用同一张预览。

盐坨子炮 (MAP10) opens its prep card from the model or the tile underneath. Hit testing uses the rendered
mesh on the 3D board and the rendered box on the 2D board. Only the primary button opens it, and a unit on the
same press wins. The cannon reports its stage tile directly, including the row-6 mounts outside the Boss prep
deployment grid.

阻隔工事 (`trap_1105_accrate`, renderer `crate`; 0.3.1, GitHub #663, DESIGN §34.7): static prep crates and
battle DeviceViews use the client's own 636-vertex / 344-triangle model and `TX_trap_1105_accrate`, extracted under
`mesh/trap_110`, with its authored UVs. The battle prefab's identity parents, model rotation −90° about X and scale
0.01 map the OBJ to board coordinates (−x, z, y) × 0.01; the authored pivot stays, footprint ≈ 1.013 × 1.019 tiles,
base 0.00175 and top 0.83772. `trapMaterial` uses `MT_trap_1105_accrate` (`Torappu/Scene/Trap/Shadow`, `_Ambient`
0.809, `_Diffuse` 0.271), the active scene's key light and the existing focus falloff. **[ASSUMED]** the shader formula
and omitted realtime shadows are the same approximation as 射击台 above; the client's separate sprite shadow is not
reproduced. Battle crates retain the existing shrinking / opacity death fade and have independent opacity uniforms;
their HP bars use the actual model height plus the existing 0.35 offset. A board-mode switch changes the dimensions
and HUD height on the same frame. Without the mesh, normals, UVs or texture, crates keep the old `s_common_box_01`
box with projected atlas UVs and `mat.board` (procedural box if that mesh is missing too). Mounds always retain that
old box. The 2D board keeps its atlas crops and 0.84 × 0.74 device box; `boxProjectUV` and the atlas rects remain.

Water (`materials.js waterMaterial`, `applyWaterMaterial`; issue #549, idea from PR #555): the board's water tiles
and the official scene's **StylizedWater surfaces use one shader**, with the active map's own deep/shallow colours,
normal tiling/strength and two scroll speeds, sun direction, glossiness, caustics and colour/sky intensity.
`load.js sceneWaterInfo` picks a surface by shader ending `/StylizedWater`, then material name `_water<digits>`;
a valid explicit `scene.json waterMaterial` wins. **[ASSUMED]** when there are multiple surfaces the board uses the
first matching shader record; scene meshes retain their individual records (including the yellow-green `water2`
in act1 m05 / act2 m04). `DynamicWaterTile` is a platform decal, not a surface: it cannot select the board water and
keeps its previous approximation. Only an active, successfully built scene changes the board water; preloading,
switching, replacing or removing packs cannot leave another stage's colours or a disposed reflection on it.
Missing records restore `WATER_DEFAULTS` (the procedural board's appearance); missing fields within a record use
`SCENE_WATER_DEFAULTS` (the extracted `MT_AutochessSand_water` values).

Water uses #571's colour convention: water colour, reflection, highlights and caustics combine in **display/Gamma
values**, clamp to 1, then exact sRGB `toLinear`, the existing linear focus falloff, and `<colorspace_fragment>`.
The scene's decoded reflection cube is shared with its lit materials, sampled with the actual camera reflection
and board z negated (`rd.x, rd.y, -rd.z`), multiplied by `env.range`; only a missing cube uses a two-stop sky
gradient. **[ASSUMED]** the scene cube stands in for the water's `_Skybox`; `WATER_TUNING` uses sky/specular/caustics
gains **0.15 / 0.6 / 0.2 with a cube**, **0.22 / 1.6 / 0.35 without**, with alpha lift **0.2**. These are provisional
values for screenshot review: reflection replaces a fraction of the base, rather than adding another sky, and the
smaller gains with a cube limit repeated brightening. Also **[ASSUMED]**: glossiness ×128 (minimum 2) as a Phong
exponent; wet blend `0.08 + 0.2 N·L` instead of shore depth; caustics tint `(0.55,0.85,0.9)` and distortion `0.08`;
specular tint `(0.5,0.6,0.65)`; display-space gradient `(0.10,0.12,0.15)` → `(0.30,0.36,0.44)`;
roughness mip curve `r(1.7−0.7r) × (mips−1)` (missing mip count: 7 levels); `_SunDir` interpreted as toward the sun
in the scene's Unity frame, with z negated into board space. The board's normal/caustics maps are reused and can
fall back independently; water-specific flow distortion, `_SkyCurvatureMask`, `_CausticCtrl`, foam and the separate
sun-disc controls are not reproduced. **[ASSUMED]** procedural defaults encode the old deep/shallow RGB as sRGB,
with caustics tint `(0.28,0.25,0.23)` and specular tint `(0.8,0.65,0.6)` approximating the old display output; they
retain the old tiling, scrolling, sun, fixed view, wet blend, exponent 40 and opacity 0.9, with no sky contribution.
Browser screenshot acceptance, including highlights and both water records, remains necessary; these are not a
claim of matching the official StylizedWater formula.

Target: a **real 3D board layer** rendered with three.js (vendored ESM, no CDN) underneath the existing Pixi layer:
- Geometry generated from `data/stages.json` like the official builder: LOW tiles = top quads; HIGH tiles = raised blocks with side walls; forbidden/void, fences, gates (red), objective (blue), hand/temp pads, special terrain; UVs mapped onto the official atlas regions (reuse/extend `public/assets/local/map/autochess/tiles.json`); normal + emission + metallic maps; lighting tuned to match official screenshots (key directional light, ambient/hemisphere, soft contact shadows); official background meshes & texture; device meshes (OBJ exported by `tools/local-extract`) with their textures; animated gate/objective effects.
- One camera model drives both layers: `public/js/render/projection.js` keeps its public API (`worldToScreen`, `screenToWorld`/tile picking, presets, transitions) but derives it from a three.js `PerspectiveCamera` initialised from the official configBlackBoard framing, so Spine units, FX, drag/drop and hit-testing stay aligned with the 3D board.
- Must degrade gracefully: when local-client art or WebGL2 features are missing, fall back to the current 2D atlas board; keep 60 fps (static geometry merged into few draw calls; textures mipmapped; DPR-aware).
- Implemented (`public/js/render/board3d/*`, `render/app.js`): three.js is downloaded only when the local-art manifest lists the board atlas; the built 3D area, the drawn 2D rows and the lit rect follow `viewKind(kind, {rect})` (the field the camera actually shows: a 'prep' camera on rows ≤ 6 = `bossPrep`); the background plane is extended with mirrored copies and the clear colour matches the fog (no visible edge at any aspect); battle crates live in their own group (survive scene rebuilds) and follow the board mode (`switchableBox`: 3D mesh ⇄ 2D box on a mode switch or a lost WebGL context); quality 'low' drops shadows; `?board=2d|3d` overrides. The direction wheel's range stripes sit between the board canvas and the unit canvas.
- Done: Final Assault / Hidden Core prep takes place on your own half of the boss field (research 09 §1.2): pieces shown at boss-field positions (row − 7; right-hand player mirrored col → 20 − col, RIGHT ↔ LEFT), drop targets and wheel directions mapped back to board coordinates (`prepCamera` → `bossPrep` in public/js/ui/gameLogic.js; covered by the playtest2 browser tests). A scout of such a board (`m.field` prep of a boss round) comes in boss-field coordinates with the player's `side` and is framed the same way, the leader standing at its spawn (0.2.0, community report item 55). Both players of a pair are shown together, as in the battle (0.2.0, community report item 51): the partner's board stands on the other half (`m.private.bossMate` units, already in boss-field coordinates: mirrored on the right half, RIGHT ↔ LEFT; read-only `m:<uid>` views of `render/app.js syncMates`), the whole boss field is lit, a scout carries both halves (`mate`), and the team panel frames the pair's avatars in the official green (`ui/battle bg_team_border` tinted, a plain ring without the local art; `gameLogic teamFrameIds`) from the round's start through the fight.

---

Clipboard exports (`ui/clipboard.js`, §28.3) first use the secure Clipboard API. The textarea fallback for LAN
play stays inside the active modal/guide focus boundary; it copies only after focus and the complete selection
are verified, and cleans up / restores focus on both success and failure. Failure exposes the existing manual-copy UI.


Push/pull slides preserve the target's pre-hit facing through the waiting and moving phases (`keepFacing`, §28.9).
Explicit false and unmarked raw displacements face the travel direction. Normal snapshot facing resumes on landing.
[ASSUMED] unrecorded push sources and reverse-facing hook pulls use the same display rule as the cited examples.
心虚设计师 publishes `b.snap` `face` (±1) while it stands (#869, §35.108). The model uses that sign when it is not
sliding, so a block — which freezes velocity — still turns it with the front cut. The nine-field tuple is unchanged.

### Local preferences and recovery (§28.14, §28.18–20)

Settings persist `textSize` (sm/md/lg/xl; default sm), `voiceLang` (cn/jp/en/kr; default cn), `voiceNative` (the
本土语言 switch; default false), `voiceOverrides` (charId → cn/jp/en/kr/native; default empty), `deploymentZoom`
(部署时镜头缩放; default false; an explicit saved boolean wins, otherwise the old `prepDeployFold === true` migrates
to on; `prepDeployFold` remains a synchronized compatibility alias) and `ammoEnergyCount`
(显示弹药与能量数量; default false). A saved `ammoCount` or `mysticEnergy` of `true` migrates into `ammoEnergyCount`
on read and is not written back. CSS text uses `--t`;
the layout rem, camera and board geometry stay unchanged. Larger text and translated controls wrap within the settings
modal. The normal roster detail and chosen DIY cards expose each operator's voice preference, shared across that
charId's forms, listing only the dubs this server has and offering a preview. An absent override follows the global
preference, then the own-language dub when the switch is on and the operator has one, then Chinese. A missing line
falls back to the Chinese file of the same name. Changing the global language does not clear per-operator choices.
The title screen's 下载资源管理 → 干员语音 section manages a separate download selection (`sp.pref.voiceDownloads`),
independent of playback and interface language: one row per operator, multiple language checkboxes and preview.
Language checkboxes outside the table select/clear that language for all voiced operators, regardless of search;
partially selected languages show an indeterminate state. Chinese is selected initially; users may select one
or several available dubs per voiced operator. Individual and bulk deselection retain the last available selected
dub. Bulk clear removes a language only where another is selected; the global checkbox becomes indeterminate
when some operators must retain it. Older empty or stale selections resolve to Chinese, else the first available dub. Predownload fetches exactly these selections, without implicit Chinese fallback.
Starting/resuming after a download selection change rebuilds the queue; existing cached files are retained.

异形屏适配 (`ui/screenFit.js`) persists `sp.pref.screenFit` — four whole pixel offsets `{ l, r, t, b }` in ±100 (inward
positive; the settings show each as a 0–100 slider, 50 = 0, 2 px a step) — on this device only. While any offset is
non-zero, `<html data-fit>` with `--fit-l/r/t/b` makes `.app-root` and the full-page panels (统计数据, 干员调配, 玩法说明)
the inset box and computes the layout rem from it (css/devices.css §5); dialogs and toasts keep the whole screen. The
board is sized from its host, and `fieldHost.js hudBands` measures the HUD from the host's top. All zero leaves no
attribute: the page is exactly the unmoved one.
The same preference holds 界面大小 (`ui`, 0.3.2, §35.43; reworked from PR #838): a percentage 75–100 in 5 % steps, 100
by default, set by hand only (no automatic factor, nothing reads visualViewport). Under 100 % `<html>` gets
`--sp-ui` (the fraction); theme.css and devices.css multiply both layout roots by it, so every rem and the HUD bands the
prep cameras keep clear follow. Every `max(<rem>, <N>px)` floor in public/css carries it: a size floor (width, height,
min-*, flex, grid tracks, custom properties) above 32 px as `max(<rem>, 32px, calc(Npx * var(--sp-ui, 1)))`, so a touch
target ≥ 32 px stays ≥ 32 px, one of 32 px or less stays `max(<rem>, Npx)` (it never shrinks); the others as
`calc(Npx * var(--sp-ui, 1))`, except a value that mirrors a size floor (the narrow-touch detail card's bottom above the
⚙ row, sweep's header band), which copies that floor exactly. The readability floors are the exemptions: font-size,
line-height and letter-spacing floors stay px. The size applies at 文字大小 小 only (`effectiveUi`): 中 / 大 / 特大 keep
their 64 / 76 / 88 px `--t` floors and the interface at 100 % (the row is disabled with a note; the stored size returns at
小), since those floors outgrew boxes that shrank; 小's `--t` (1rem, no floor) follows the layout. A drag moves only the
reading; the size applies on release (`pointerup` or `change`). The reading is dropped on `pointercancel` / blur and by
−, + and 重置, and ignored once the stored size changes (Chrome fires no `change` when a drag ends on its start value;
§35.45). A disabled row stores nothing, even on the `pointerup` Chrome still sends it (§35.47). On short screens
(≤ 520 px) the lobby's 选择同盟方式 / 选择模拟协议 column and the protocol brief divide their rem width by --sp-ui and keep
their unscaled size, since the text floors and px paddings inside do not shrink (§35.47). `test/ui/ui-size.test.js`
guards every floor. At 100 % no property is set: the page is the design itself.
Overrides are local listening preferences, absent from room loadouts and their exports.

干员调配's 卡片视图 (`screens/loadout.js` DeckView / DeckCard / TierMark / DeckBar, optional; PR #811, §35.18) persists
`sp.pref.loadout.view` — `'list'` (the default, the aligned rows) or `'deck'` — in this browser only. The deck lays the
干员调配 tab out after the event's 物资调配处: a group per tier scrolling sideways (two rows behind a tall tier marker),
the 甄选干员 cards of the 自选编队 slots closing tiers 5 and 6 (they open that tab), a bottom bar jumping to a tier, and
快速配置 — a column of the skills, the elite's modules or the 潜能 / 练度 selects beside every card, with the list rows'
own handlers. A card's picture is an `OperatorImage` portrait (the owner's picture-only outfit, B6). A card opens the
list's Detail in a drawer over the deck's left; on that tab Esc closes a popover, 快速配置, the drawer, then the
overlay, and leaving the tab (干员持有, the 甄选干员 card, `openLoadout(…, tab)`) closes all three, so one Esc there
closes the overlay. The tier marker is the official `shopLevelSprite/shop_level_tag_N` (data/assets.json) at its
design size, a CSS marker (NO. and the numeral, no slogan of our own) its fallback; [ASSUMED] that the event screen
draws this sprite (its name and look; activity_table `shopLevelDisplayDataDict` confirms one group per shop level).
While the match's loadout is locked the bottom bar carries a 「本局已锁定 · 下一局生效」 chip — the top bar's note is cut
short or hidden on narrow screens and gives way to the hints in 快速配置. The bar holds the tier at the deck's left edge
as its own state (DeckBarLive), so a scroll across tiers redraws the bar, not the 112 cards. ⓘ opens 「卡片视图说明」,
the remake's own tips (the official tutorial chapter keeps the name 调度手册). The opening 转场 is the card view's only
(maintainer's decision, 2026-10-21): the list keeps its 200 ms `lo-in`, and its ≤1000 px roster / detail toggle replays
nothing. [ASSUMED], with no screenshot or video of the event screen offline: the card frame and colours, the two-row
flow, the bottom bar, the 快速配置 columns, the 转场 timings, and ONE combined 甄选干员 card per tier where the official
data lists two DIY slots (`charChessDiySlotIdList`). Both views read and write the same loadout store, so the room and
the server see nothing new. Normal / elite level indicators read each form's `status.phase` and `status.level`:
`PromotionIcon` uses the official `elite/elite_0..2` sprites (missing art: `E0` / `E1` / `E2`), never a fixed two-bar
glyph or a phase inferred from shop tier. The tier badge reserves the full square image height above these indicators,
including at every text size and UI scale. Settlement uses the same icon and the resolved chess / stand-in / DIY
record's status; absent records have no phase icon and show `—` for level (§35.18 card-icon review).

Automatic combat screen wake lock restores the official mobile client's screen-awake experience. App requests it
for players and spectators when `isCombatPhase(phase)` holds for a valid ongoing match; an ended/absent room or an
existing result does not qualify. 设置 →「全屏时保持屏幕常亮」 (`fullscreenWakeLock`, default false) is an additional
opt-in for fullscreen on any app screen, persisted in `sp.pref.settings`. One App-level hook owns both reasons, so
overlapping combat and fullscreen keep the same lock. When neither reason holds, on hiding the page or unmounting,
release the lock and cancel a pending gesture retry; returning visible while active requests again. A failed normal
request retries once on the next pointer/touch gesture, and a failed retry stays silent. Late results are released.
The short fullscreen hint links to a tooltip describing HTTPS or a trustworthy local address, Screen Wake Lock API
support, foreground visibility, and possible system restrictions. Hover, keyboard focus, or a tap opens it; outside
input or Escape closes it. Only iOS/iPadOS shows the Low Power Mode caveat; device detection affects this text only.

The title and lobby offer explicit recovery of a previously saved local match seat. `sp.matches` stores bounded name /
room-code metadata indexed by token hash; the existing four-entry `sp.tokens` ring remains the authority. Recovery
rechecks BroadcastChannel claims before selecting the token in memory and reconnecting in the same document.
Only the server's `welcome` (`saveToken`) persists that selection and its first-welcome stamp (`sp.tokenWelcome`,
bound to the token hash). Refreshing or reconnecting the same token preserves that stamp. A tab with a session token
initializes with that token or null, never another recent token, and answers ownership queries during initialization.
An earlier welcome takes precedence; equal stamps prefer an already welcomed live document over a copied session,
then tab id breaks ties. A session token without a stamp still outranks a tentative shared-token selection. A pending
recovery yields when the original owner returns; a later welcomed holder also gives up its local claim and pending
reconnect. `hello.noReplace` prevents tentative recovery from evicting a connected session even if its hello is already
in flight; `hello.claimAt` preserves the earlier-welcome priority for established holders' in-flight reconnects. A stale
welcome never reaches the store or flushes queued game actions. Nickname persistence also waits for welcome, so a
refused recovery can return to the previous identity and nickname. It does not identify players by name or IP.
Without BroadcastChannel it refuses shared recovery. Server restart / expiry clears
obsolete metadata on the next welcome. A spectator never registers a recoverable player seat.

The title and match fullscreen control (`FullscreenButton`) uses the detected native Fullscreen API when the
browser has it. On iOS/iPadOS without element fullscreen, the same button opens translated Safari Home Screen
steps (Share → Add to Home Screen, including “Open as Web App” when that switch is shown). iPhone copy says to
turn the phone sideways; iPad copy, including iPadOS desktop mode, is titled for iPad and does not say to turn
a phone sideways. iOS Chrome and Firefox see the “open in Safari” step. An already standalone window without
native fullscreen hides the control. Wake lock, the rotate hint and the `beforeinstallprompt` install button
are unchanged. [ASSUMED] reusing the fullscreen control as the installation-guidance entry (issue #413).

`manifest.json` enables browser installation. The maintainer's revised decision of 2026-10-10 is to
**沿用 0.2.x 的薄荷绿城堡并精修**: `public/icons/app.svg` keeps the existing three-battlement rook, inset tower
and splayed base in mint `#4ed8af` on dark `#0c0f0e`. Refinement B narrows the tower, balances the battlements,
thins the base and increases breathing room. It has no lettering, gradients or gloss and uses no official art,
logos, icons or fonts.
`tools/export-app-icons.py` exports 192/512 px PNGs for `any` and separate opaque `maskable` icons: the latter scale
only the mark to 87.5%, keeping every foreground pixel inside the central circle of radius 40% of the canvas.
The same master supplies 16/32/48 px PNG / ICO favicons and the 180 px Apple touch icon linked from `index.html`.
These project-owned assets live in `public/icons/` and ship in full and lite packages; ASSETS.md records their provenance.
The install button appears only for a live browser install offer and hides
in standalone/fullscreen windows or after installation. Every offer is consumed before awaiting the prompt, including
cancellation or failure. The install button does not register a service worker and does not make the server available
offline. A separate asset-only worker (`public/sw.js`) may be registered on HTTPS or localhost to serve imported
hashed art from Cache Storage; it does not intercept the page, scripts, `/data/`, `/sim/` or `/ws`. HTTPS or
localhost and browser support still govern installation.

Imported-art index additions and old-version pruning serialize their full read/modify/write operations with the same
origin-wide Web Lock (`sp-imported-assets-v1:index`); the cache name and index JSON format stay unchanged. This prevents
cooperating tabs from losing index updates. It does not lock an import's file writes or cache clearing. A browser
without Web Locks keeps the previous sequential behaviour, without cross-tab serialization (ASSETS.md).

### Skill-mode sound and delayed models (§28.17, §28.22)

The audio manifest can carry `attacks` / `hits` plus independent `attackMix` / `hitMix` by skill index. Only an active
skill uses a mode bank. The slot is the skill that switches to that attack mode (§34.3), not the `_d` / `_h` / `_s`
letter on the file. An unclaimed mode named exactly `S<n>` is skill n [ASSUMED]; a mode another skill links is not taken. Impacts remember the mode at the time of the attack; an end event cancels a queued start for
an unknown unit, and a late-join snapshot restores the current mode. A mode without a bank falls back to its normal
sound. A selected mode with no mix uses its own default volume/probability, not the ordinary bank's mix.

Attack / hit playback follows `excel/audio_data.json soundFXBanks` (§34.25, GitHub #680):
`audio.sfx.pools` retains each selected bank's `maxSoundAllowed` / `popOldest` and each candidate file's
`minPitch` / `maxPitch` / `delay` (seconds). Unit `pools` and per-skill `attackPools` / `hitPools` identify the bank.
A full pool with `popOldest: true` stops its oldest instance for the new one; otherwise the new sound is dropped.
Aliases share their target bank's pool; distinct banks using one file keep separate limits. Pitch is drawn uniformly
within the played file's own range with client-only randomness ([ASSUMED] uniform distribution); playback starts after its own delay on the audio clock.
The maintainer chose 0.3.1 for this change (reply draft A). [ASSUMED] The remake retains its global 8-voice budget,
160 ms per-unit/role cooldown and 45 ms per-URL gap at playback admission to guard high game speeds. Decoding and
delayed requests reserve no playing slots: admission and takeover happen only when the file's delay has elapsed
after decoding, on the audio clock (a suspended context does not consume that delay). This keeps a sustained stream
audible even when attacks arrive faster than the delay; Chen's official attack bank has cap 2, takeover and delay 0.6 s.
[ASSUMED] At most 64 decoding/delayed requests wait independently of playing slots. A stalled URL has one decode
subscriber and retains only the latest request per bank/unit-role; at most 64 unresolved URL subscriptions survive
across fields, so repeated field changes cannot grow a stalled promise's handler list. Undecoded requests older than
2500 real ms are discarded when decoding finishes. Field replacement, returning to prep and game-screen cleanup
invalidate pending callbacks with a field generation token, cancel delay timers and stop playing pool sources.
These queue bounds, expiry and lifecycle/scheduling choices are web-client guards [ASSUMED]. A zero bank limit means no
bank cap, still subject to the global budget. Missing pool metadata keeps the legacy two-copy behavior; sparse/custom
banks default to cap 2, no takeover, pitch 1 and delay 0. A cosmetic replacement absent from the bank's file list uses
pitch 1 and delay 0 with the bank's cap. These are client presentation choices; no sim or golden change.

A model that arrives after an actual deployment continues Start at the elapsed game time; after the clip's duration it
shows the current base pose. A subsequent attack/death supersedes that pending entrance. That change (0.2.3) added no
deployment sound or per-phase animation schedule; the prep landings of §31.8 below add both for prep pieces.

The simplified-view notice describes a renderer load failure, rather than declaring the device incapable of 3D.
On same-battle metadata refresh, remembered once-spawned device records also seed the renderer's new entry (§29.14).
This preserves device tile picking and live-HP cards; records explicitly supplied by the refresh take precedence,
and a different field never inherits the previous field's devices.
The same fallback covers import failure, timeout and WebGL initialization errors; a reload can retry.
It does not diagnose a particular user's GPU or persist a disabled renderer preference (§28.25).

### Local statistics

The statistics page is being progressively aligned with the [official statistics template](https://ak-webview.hypergryph.com/autoChess/act1autochess).

Accumulated play time appears first in the 战斗累计 tab, alongside the combat sums. It uses the same `duration.totalMs` aggregation and existing minute / hour formatting; the move changes no counting rule.

The overview displays `Dr. <nickname>` from the active session's `me.name` only. A successful history import
restores the newest usable self nickname from that file only when the current name is empty; an existing name wins.
Validate restored names with the title entry's sanitizer, update `me.name` and saved `sp.name`, and fill an empty
entry field without entering the lobby. Entering a nickname and server welcome already update both name locations.
Display 未知 while no current or usable imported name is available.
The trophies icon uses the existing asset manifest. Compaction and export/import retain trophy awards; older already-compacted rows whose awards were discarded cannot be restored by this display. This is local recorded data, not an official account trophy balance.

A strategy earns its corner badge after 3 successful defenses (`bands.victorCount`; [research 01](../research/01-core-rules.md)).
The stats page, the lobby's achievement dialog and the strategy draft's wall (`screens/bandDraft.js` draftRecords) all read
`strategyBadgeIds`, aggregating historical clears across seasons by strategy portrait. Filtered statistics remain scoped to the selected version; earned strategy badges follow the non-official match filter instead.

[ASSUMED] Alliance usage means active in the local player's final settlement: once per match, independent of layers;
inactive bonds retaining layers, teammates and partial quit snapshots do not count. The 0.3.0 storage version (v2, the
same step as the content set of §32.6) keeps `usedBondIds` when discarding full replay details; v1 full rows still work,
but discarded old bond data is not reconstructed. v3 (0.3.2, DESIGN §35.23) adds a record's official `version` (see
"Official versions" below). Records whose room mode is unknown (`roomMode` null) count in the
total but in neither mode row: a line under the rows gives their number (DESIGN §32.14.16).

Title-count display uses the following 20-award boundary, confirmed in the official statistics template:

| Count | Display behavior |
|---|---|
| Below 20 | Not full; fill grows with the count; no count highlight. |
| Exactly 20 | Full fill and count highlight. |
| Above 20 | Full fill and count highlight; the number continues to show the actual count. |

Community UI and recovery (§29.6): DIY reuses roster stats and skill previews; Swire's coins and, with 设置「显示弹药与能量数量」 on, a 秘术师's stored attack energies (GitHub #633, PR #636) show current/cap. The lobby player chip opens statistics and the responsive header keeps optional controls from overlapping its title. Settlement's summary scrolls separately from Return. Failed board art can retry, and failed three.js imports use two bounded fresh URLs. Failed engine initialization can remount on online/visibility, at most twice consecutively, cleaning up each previous view; explicit fallback/2D stays selected.

0.3.2 (§35.17, PR #664): a page reopened directly into a match can exceed the 12 s engine-import
deadline while its module graph is still downloading. Only a timeout fallback schedules automatic retries after 2 s and then
8 s [ASSUMED], with a two-attempt automatic budget separate from the existing two online/visibility retries. A long
outage must not consume those event retries before connectivity or the player returns. Hidden/offline pages do not
spend an attempt; their normal events resume recovery. Successful initialization resets both budgets. Each attempt
cleans up the previous view, and leaving the screen cancels its timer. Explicit `?render=fallback` never retries;
`?board=2d` still selects the 2D board inside the normal renderer. No simulation or match is restarted.
Non-timeout failures (including missing WebGL) do not schedule automatic retries. The fallback notice is shown once
per mounted match, not again after a loading/retry cycle. The event retry limit is independent of the delay list.

Replacing a field renderer also resets the game screen's entered-view identity. Frames are buffered while the replacement loads; after subscribing, the local runner re-shows full current metadata/snapshot, or the server resends the watched field. Real local and server-streamed battles preserve the same simulation object and clock through recovery, including enemies spawned before the new renderer existed.

§30.4: the HP tower retains current HP until settlement and shows pending loss separately. Shop refresh is single
flight per client until its promise settles (success or error); the button and R key share that state. DIY-only
potential/cultivation changes are exportable; spectator member resolution includes the owner's DIY selection.
Bond tooltips show banned visible members in one clamped scrollable compound box, stacked on narrow screens.
An open list updates on member changes; long-press lists persist for reading and close on outside tap/Escape.
The developer simulation checker and its bounded verification claims are specified in SIM §11 and history §30.5.

Operator attack clips play once per actual attack (§30.7), retaining their interval-based speed. A prepared wind-up
is consumed without replay; a later queued attack may start during the previous recovery. Without another attack
the actor returns to base/skill idle. Late operator events still start at the strike frame; no sim timing changes.

§34.31: Blemishine's S2 strikes use her official S2 mode's `Attack` (`Attack_Down` when facing down and available),
while `Skill_2` remains the cast; S3 retains `Skill_3`. Read only the effects index the field already loaded.
The same verified S2 mapping applies without it: the manifest's cast has OnAttack, so absence of that event alone
cannot identify this cast. The legacy index omits per-mode animation remaps and skin key-to-clip tables; until
those are exported, unverified skills retain their existing roles with or without the index [ASSUMED], rather than
treating every raw `Attack` key as the normal skeleton clip. Held loops (§34.4/§34.4.1) and distinct skill idles
(§23.13) keep their rules.
§35.20 additionally verifies the normal attack role for 德克萨斯 S1/S2 (`Attack_Loop`), 伺夜 S1/S2 (`Attack`,
Front DOWN `Attack_Down`), 归溟幽灵鲨 S1 (`Attack`, Front DOWN `Attack_Down`), 焰影苇草 S2 (`Attack`) and
耀骑士临光 S2 (`Attack_Loop`). Both Front and Back use the same verified rule, including the cast clips that
contain OnAttack. Index arrival/absence does not change this selection; Specter's initial Empty mode is a cast
transition, not her subsequent attack mode. The model's normal role preserves its Begin/End and downward variant.
[ASSUMED] Cosmetic models use their declared normal role; absent clips retain the old fallback. An explicitly
different plugin skill in the same slot does not inherit the mapping. No form, held loop, own idle, skill-start/end
animation or simulation timing changes. 郁金香's alleged S2 remains unimplemented (§35.21): the official tables
give her only S1; the `Skill_2` animation belongs to that skill's empty-target branch.

Connection recovery sits above the AI-away overlay and below global modals (§30.8), so a replaced session can
be reclaimed by pointer while away. This does not change the stacking behavior of modals nested inside a screen.

§30.20: 设置 →「官方伤害数字」 defaults off. Off, damage numbers stay the typed every-hit popups. On, and only
while 「显示伤害数字」 is also on, the field draws a red integer for a `dmg` tuple marked `'r'` and a yellow MISS
for a dodge fx whose payload is `num: 'm'` (PRTS 作战机制 「伤害红字（暴击）」). Ordinary hits and heals draw no
digits in that mode. The mark is computed in the sim; the random offset above the model is client-side. The
simplified board uses the same mark with a fixed slot. The title footer links the project repository in a new tab.

「显示伤害数字」同时控制 Pixi 棋盘和简化棋盘的资源飘字。官方模式显示情报官技能、冲锋手击杀回费和行商扣费，普通模式另显示尖兵技能回费。技力只显示盟约、天赋与技能的额外回复。按实际到账量分别显示白色 COST、红色扣费、青色 SP，零变化不显示。来源范围、位置和小数位约定见 [§37.3](../history/0.4.0.md)。

### Official versions (DESIGN §35.23, M1)

Presentation assets cover the union of the installed official builds by operator/enemy/icon identity, including
backups and summons; chess ids reused by another season never replace an operator's art. The shared manifest
contains each version's base/E2 pictures, skill and strategy icons and models; optional local models/effects use
the same local manifests and package pipeline. Adding earlier-version art preserves existing default-version
entries. Full illustrations/outfits remain cosmetic-plugin layers for all versions (§35.109, ASSETS.md "Id scope").

Version-dependent caches must follow the active data objects or resolved asset URLs (§36.3). Item plates in the
preparation area and scouted hands cache by icon URL, image readiness and frame colour, never by reused item id.
A removed icon returns to its placeholder; obsolete asynchronous loads cannot replace the current icon.
The renderer's composed stand-in / DIY lookups validate their chess and backups sources on reuse.

The page shows one official version's data at a time (`public/js/versions.js`): in the lobby this browser's choice
(`sp.pref.lobby.version`, a registry id of `shared/versions.js`) when welcome lists it, else the server's default
(welcome.versions' `default`), else 第二期下半 (`DEFAULT_VERSION`, a code constant); in a room the room's version
(`room.state.version`, absent = 第二期下半); a result shown after its room is gone (a kick, a grace timeout, a settlement
left open — also on a reloaded page that never saw the room) keeps the version its frames name (`m.result` / `m.public`
`version`, non-default only: `versions.js matchFrameVersion`; absent = 第二期下半, never the lobby's), and main.js records
it under that version; 统计数据's replay of a stored match shows its version while it is open (the store's
`replayVersion`, set when the row opens — in a room it equals the room's — and cleared when the replay or 统计数据 closes;
the lobby preference is never changed). Without
welcome.versions (a server that offers only 第二期下半) the switch does not exist and nothing below runs. A default server lists every version (G4, §35.23.11).

The lobby switch keeps the full season and part visible as 文字大小 grows: its width follows its label rather than a
fixed rem cap, and the top bar reserves that width beside its tools ([ASSUMED] presentation policy, §35.23.12). The hub
checks include all five languages, all four text sizes, and 界面大小 75 % at 小, with the switch inside the bar and its
hit target clear of the other controls.

**Data.** `content.js installContentSet` follows the version shown: 第二期下半 → the server's own files
(`data.setContent(null)`); another version → `loadVersionSet(cs, id)`: the version's `/cs/<cs16>/index.json` (it must
be `vanilla: true`, name the version expected, carry no plugins and no settings, and its composition must hash to the
cs — the room's `room.state.content.cs` in a room, welcome's entry in the lobby), every data file it lists — only under
`/data/versions/<slug>/`, no `..` — and its official-bounds snapshot under `/cs/<cs16>/`, each checked by size and
SHA-256 of its bytes before it is decoded. `data.js` then shows the files (`setContent({ id: cs, values })`; a
version's files take only the Chinese texts — `versionFiles`, the language folder is keyed by 第二期下半's ids — until
M3), and `contentSet` says `{ cs, kind: 'version', version, status, loaded, total }`. The set on screen stays until the
next one is checked (lobby 第一期 → a room of 第二期上半 never shows 第二期下半 in between); a gameplay plugin room still
starts from the server's files (its own path, `kind: 'plugins'`, unchanged). The last two checked version sets are kept
(`VERSION_CACHE`): a lobby ⇄ room round trip downloads and checks nothing twice. `room.contentReady { cs }` is sent only
for the room's own content (never from the lobby), again whenever this page's seat or spectator entry shows another
state (a reconnect, a page returning to a kept set). A set that fails is said once per set (「版本数据未能通过校验…」),
told `{ ok: false }`, and the page falls back to the server's files; the lobby chip offers 重试 (`retryContentSet`).
`pageVersion()` is the version of the data on screen. The battle runner simulates a version set on the page's own
Battle (`simContent` carries `version` and the bounds; no Worker: the set runs no script, so 作战统计 works) and warms up
on `room.content.cs` for a version room. `main.js warmGameData` fetches only the art list in a version room (the set
brings the game files). GameScreen waits for the version set (a spectator joining a running match, a reload or a
resume would otherwise draw frames with the lobby's data, whose chess ids name other operators). `diag.js contentLine`
adds ` version=<id>`.

**Lobby.** `ui/versionPicker.js`: VersionSwitch (the chip before 恢复本机对局; a single non-default entry is a plain tag;
载入中 n% / 校验失败 + 重试) and VersionPicker (the project's Modal: one row per enabled version, oldest official period on top — `inPeriodOrder`, by
`VERSION_PERIODS` `from`; the stats screen's version filter uses the same order — its name, the official
period line, 当前 / 服务器默认 / 预览 with 「核心规则已按该版本。悬赏抽取、部分数值和六名敌人的攻击前摇仍是推算」 [ASSUMED], and in a language other than
Simplified Chinese that its game texts are Chinese for now). The title shows a non-default version under 盟约.
选择模拟协议 lists `offeredDifficulties(config, roomMode)` of the version shown (its config's modes) and selects
`fallbackDifficulty` (the server's rule: the highest offered below, else the lowest) when the remembered difficulty is
not offered — `sp.pref.lobby.difficulty` changes only on a pick; the cards wait (spinner, disabled) while the version
loads, and when its set failed it says 版本数据校验失败 with 重试 (`retryContentSet`; the chip's 重试 is under the modal). `room.create` carries `version` only when welcome.versions exists, and `soloUnlimited: true` only when the
version's solo is timed and this browser's 「不限时」 pref (`sp.pref.lobby.soloUnlimited`, default off) is on. For that
version the dialog shows the switch, and the 独立模拟 card states the 300 s / 150 s rule or 不限时 (while the version's
data is not on screen the card states no time rule). A version whose solo is already untimed keeps 「休整期与机变阶段不限时」
on the long line and 「1 名博士」 on a phone. The 成就统计 card counts the season of the
version shown.

**Room.** `roomFacts.needsContent` (gameplay plugins or another version) gates ready, start, the seat tags and the
status line; `modded` stays the 非官方 mark. A version room's words: 版本数据载入中 / 就绪 / 校验失败, 「等待所有博士载入
「{version}」的数据」, the two GoButton tooltips, the invite 「…盟约·{version}【…】」. `ui/pluginTag.js VersionTag` (nothing for
第二期下半) sits beside the mode in the top bar and beside UnofficialMark in the briefing, the settlement and the result
[ASSUMED placement]. The extension's ⚙ 同盟设置 contains 便利设置 → 独立模拟不限时, on by default. The host changes it before start via
`room.setConvenience`; co-op leaves it disabled, and the legacy `room.setSoloUnlimited` message remains compatible. In a timed first-period
solo, turning it off restores 300 s prep / 150 s choice timers; the briefing follows that effective switch through `soloTimeMsgid`. The
version pill beside the difficulty and ⚙'s 版本 row open the picker in room mode. The compact pill may abbreviate its
visible name with an ellipsis (the existing `versions-fit` policy, now covered on default servers too, §35.23.12);
its accessible name and the picker's version names stay complete, and its control stays inside the footer and reachable.
Gameplay plugins must declare the target official version in `versions` (absent means act2autochess); the server checks
the full dependency list before a proposal. Their panel switches follow the same declaration and explain unsupported
versions. A composed set retains the official version for page data and art lookups and displays the unofficial mark.
The host's pick
sends `room.proposeVersion` (a RATE right after a switch — every page resends its settings, which share the server's
heavy-message budget — is tried once more after 1.2 s [ASSUMED]); off during a vote and offline; read-only for everybody else. `ui/versionVote.js` (modelled on `ui/setupReroll.js`): the
strip between the 观战席 and the footer — title with agreed / voters, a countdown anchored at receipt from
`remainingMs`, the voters' chips, 同意切换 / 拒绝切换 for a voter who has not agreed, 取消投票 for the host, one request at a
time; on a short screen it floats over the seats. The settlement screen shows the same strip (`vervote--float`), so a
doctor still reading the result can vote. While 干员调配 or 统计数据 covers the room (fixed overlays at z 55), a voter or the
host sees the strip floating above it (`CoveredVersionVote`, `vervote--covered` z 56, mounted by main.js after the
overlays), so a vote never runs out unseen; it is its own `role="alertdialog"` (the overlays are aria-modal) and the
strip it covers is `aria-hidden` + `inert` meanwhile. The floating dialog takes focus on its section when it appears and
returns it when dismissed; the countdown is `aria-hidden`, so the live region never announces its ticks. A floating
strip never grows past the screen: on a short screen its text scrolls above the buttons, as does the room's own fixed
strip. Version tags wrap their whole name on short screens, keeping the part visible. Screens that memoise rows or
lookups of the data (干员调配, 干员持有, `useGameData`,
统计数据) key them by `data.contentId()` as well as the language, so an open one follows a version switch. A change of `room.version` toasts 「同盟已切换到「{version}」」 (never on entering
a room) and closes a result of the old version still on screen (`main.js onRoomState`). When the room's version is not
the lobby's, a banner says leaving restores it (a short screen gives the line up: the pill's tooltip says it). The plugin
panel disables a gameplay switch whose manifest does not declare the room's version (the row says 「插件未声明支持当前游戏版本」; a missing `versions` list means 第二期下半 only) and shows only a
`kind: 'plugins'` set's download state.

**Settings by operator.** Chess ids are reused for other operators across versions (第一期下半's `chess_char_1_02_a` is
讯使, 第二期下半's 角峰), so `sp.pref.loadout` = `{ v: 2, byChar, ops }` and `sp.pref.ownership` = `{ v: 2, notOwnedChars }`
are keyed by charId and shared by every version. `loadoutStore.entries` / `notOwned` stay views by the chess ids of the
data on screen (`loadoutModel.charKeyMap` — a chess id → its operator, an operator → its loadout slot first —,
`entriesView`, `ownershipModel.notOwnedView`), rebuilt whenever that data changes (`installSettingsViews`, main.js) and
before a send; an edit is written back through the map of the view it was made on (`setEntries` / `setNotOwned` `base`;
`rebaseByChar` / `rebaseChars`), so an edit of a stale view is re-based, never filed under another version's operator;
operators the view does not show are kept. A v1 store (by 第二期下半's chess ids) migrates through 第二期下半's
`/data/chess.json`, fetched directly (`loadDefaultCharMap`, never through data.js, which may show another version);
nothing is sent before it settles, and a store that could not migrate is not sent against another version's data. 自选
picks are per version (`diyModel.diyPrefKey`: `sp.pref.diy` for 第二期下半, `sp.pref.diy.<slug>` else; `diyVersion` =
`pageVersion()`). 导出 writes v2 (`byChar`, `notOwnedChars`; 自选 names a non-default `version`); 导入 reads v1 (mapped
through 第二期下半's chess, `importedEntries` / `importedNotOwned`) and v2. A v1 id that is not its operator's own chess in
第二期下半 (two operators have a hidden droppable chess there, chess_char_5_18_a / chess_char_6_10_a — the visible ones of
第二期上半) is dropped by the migration and a v1 import, so a mark on it never marks the visible chess. The v2 stores also
carry the v1 fields (`entries`, `notOwned`) by 第二期下半's chess ids whenever the page has that map (loaded for the
migration or a v1 import, or the server's own files on screen; else the copy stored before), which this build ignores
and an older build on the same origin reads (a rollback, builds side by side); older builds refuse a v2 export
(来自更新的版本). Every sync (loadout, 干员持有, 自选, skins, card)
waits for the data the server checks against (`canSendSettings`): never while the page's content loads; in a room once
the room's content is on the page; outside a room only while the page shows the server's default version (the server
checks outside-room settings against that version's data, `server/lobby.js dataFor` / `csOf`: 第二期下半's own files, or
on a server whose `SP_VERSION_DEFAULT` names another version that version's checked set) — and a room entered after the
lobby could not send them sends them then (not at every room entry: the server keeps the session's copy, and five sends
at once would spend the server's heavy-message budget an edit needs). A content change (a version switch, a room's set)
sends the seat-bound settings again (loadout, 干员持有, 自选: the server checks them against the room's data and drops them
on a switch); skins and the card go out then only when their payload changed (`installPrefSync` `seatBound: false`),
and their payload follows the data on screen: the skins map is filtered to its operators (`operatorCharIds`, the set
the server keeps, on the session too — a 第一期-only operator's skin goes out once a 第一期 room's data is on the page),
the card is '' when that data lacks the operator. The wire keys of `room.loadout` / `room.ownership`
stay the chess ids of the room's data.

**Statistics.** Records of another version carry `version` (a registry id, never 第二期下半; not part of the record id;
`STATS_VERSION` 3, `MIGRATIONS[2]` rewrites nothing — a record without one played 第二期下半). 统计数据 has a version filter
(the version shown by default, every version with records, 全部版本: `recordsOfVersion`) narrowing every tab; history rows
carry the VersionTag. Re-viewing another version's settlement needs that version's data: outside a room the row offers
「切换到「X」查看」 (the page shows that version while the replay is open, `replayVersion`; the settlement opens once its data
is checked), in a room it is disabled with a hint, and a version this server does not offer (not in welcome.versions —
a server narrowed to 第二期下半 offers none) is not clickable (「这台服务器没有提供「X」，不能回看该局结算」). The replay's wait always keeps
返回统计: with 版本数据校验失败 + 重试 when the set failed, with the room's line when the room now plays another version.
Opening a row sets `replayVersion` in a room too (the room's version comes first, so nothing changes while seated): a
room left while the replay is open (a kick, the room closed) never moves the page to the lobby's version, so the
settlement stays mounted.
The peak alliance in 总览 and 成就统计 keeps its alliance and layers across version filters, but draws its lineup and
gear only when the loaded config names the record's version, including while a newly requested version downloads.
Otherwise it shows 「切换到「X」查看」: reused chess and item ids refer
to different operators and equipment. A record trimmed of its lineup needs no version switch. Alliance and strategy
ids keep their meaning; names absent from the shown version's data fall back to their ids.
The levels (`settle.js levelProgress` `season`), the lobby card and 成就统计 count one season (`recordsOfSeason`:
第一期 = both act1autochess versions, 第二期 = both act2autochess).

The guide shows 「玩法说明的图片来自第二期下半，「{version}」中部分规则不同」 for another version [ASSUMED: until the version
notes page of M3]. Tests: `test/ui/versions.test.js`, `version-content.test.js`, `loadout-charid.test.js`,
`version-vote.test.js`, `stats.test.js` / `lobby-hub.test.js` (versions), and in the browser `versions.e2e.test.js` and
the text-fit matrix `versions-fit.e2e.test.js` (four phones and two desktops, five languages, four 文字大小).

### Lobby backdrop and music (PR #643 split 8)

The lobby settings panel uses `ui/hubBackdrop.js` for backgrounds and `ui/lobbyMusic.js` for music. Both keep files in
IndexedDB on the player's browser. A backdrop image can be up to 30 MB and is converted to JPEG with a longest side
of at most 2560 pixels. A video can be up to 60 MB and is checked against 1920 × 1080 pixels and 1920 on either side.
Videos start muted. Audio can be enabled for the background in the lobby, and playback pauses when the lobby or page
is hidden. Choosing a newer file or changing the theme supersedes a pending file conversion.

The active backdrop settings are stored in `hub.backdrop`. Compatible scene and dim values can be read from the older
`lobby.media` preference. The host's legacy backdrop policy is migrated to `hubBackdrop.theme` and `hubBackdrop.dim`
(percentage), using the live keys in the console. The current local music panel accepts audio files up to 20 MB and
uses the player's background music volume. Media stays under the `blob:` policy and is included in personal backups.
默认背景随当前赛季显示规程或盟约背景。旧「夜巡」设置沿用默认背景，四个盟约版本共用上游昼夜场景。霜原、烬野、静默、自定义图片和视频及主题看板角色仍可使用。
The own track sits in the audio manager's buffer cache like any track. `_buffer` records a decoded size only while its
entry is still cached, and `_trimBuffers` drops a size without its entry, so a track switched off, deleted or replaced
while it was read or decoding can no longer leave its PCM in the budget (a 4-minute song is ~90 MB, past the whole
budget: every sound was then evicted right after it was added, until a reload; #814 review). The loop that plays or is
being started (`bgmStarting`) is never evicted. It counts toward the 64 MiB budget (20 MiB on low-memory devices,
see [client memory budgets](../ASSETS.md#other-fallbacks)). Other sounds keep at least half the budget [ASSUMED]. When over budget,
idle buffers above a quarter of it (16 or 5 MiB) leave before the LRU walk [ASSUMED]. Before, a track past the budget — the official 190.9 s
m_bat_kazimierz2_2_loop, or a long own song — flushed every sound and then itself on each start, because `bgm` is still
null while a track loads. The own music replaces every `lobby`-key screen and, in this browser, a cosmetic plugin's
`audio.bgm.lobby`; leaving the lobby screens, it is re-read from the stored file and decoded again on return when the
battle's sounds have pushed it out.

### 规程 lobby: the official screens (§37.397–§37.399, §37.402, §37.403)

Outside 设置「经典界面」 (`classicUi`, default off, `true` only; the owner's 2026-11-30 requirement that the replaced screens
stay selectable), a 规程 lobby (`seasonOf(version) === 'act3autochess'`) and a 规程 room wear the official screens of the
owner's recordings of 2026-11-30. `screens/lobby.js` decides (`official = season === REGULATION && !classicUi`; room.js
`officialProto`) and owns the state; `ui/regulationLobby.js` draws the pieces; `css/screens/lobby.css` (.reg-*, .rp-*) the look.
- **Bottom right** (`RegulationEntries`): the 个人模拟 | 联合模拟 switch (a radio group, ←/→; remembered in
  `sp.pref.lobby.simKind`, 联合模拟 at first) above the slabs — 极速模拟 + 独立模拟, or 同盟模拟 alone as the bright slab in
  the right-hand place (独立模拟 / 同盟模拟 keep the `.mode-card` hooks). The official 搜寻队友 beside 同盟模拟 is left out by
  the owner's decision of 2026-11-30 (§37.402: no player search here). 极速模拟 opens 请选择模拟难度 with the ladder's modes
  outside 规程等级 (its one row; it never overwrites the remembered level), 独立模拟 with 规程等级 20 → 1 at
  `ladderPick(levels, sp.pref.lobby.ladderMode, …)`, 同盟模拟 选择同盟方式 as before. The 干员调配 plate reads 物资调配处
  there, and so does a 规程 room's top-bar button (`officialProto`, §37.402).
- **请选择模拟难度** (`ProtocolSelect` with `official` → `RegulationProtocol`, the same props; the project's Modal): the title
  with `ui/outer/mode_choice_icon`; the hologram (`RegHolo`): the official pieces of the event's 选择模拟协议 scene
  (`ui/outer/<funny|normal|hard|abyss|training>_*`: ship, squares and glows, defenders, thorns, ID card, floor text, crosses) at
  1.47× their pixel size in a 1300 × 800 view box, laid out after the recording [ASSUMED: positions, defender rows, thorn
  counts], with a drawn grid, cable, scan lines and flicker; 极速模拟 wears 标准's set; without the local client the drawn
  `ProtocolScene`. The list (`regRows`): a laddered solo's 规程等级 by `sortId` descending, then its other modes; a co-op
  room's offered difficulties 终极 → 标准 (the room's pill) (入门协议, `mode_training_2`, LOCAL and out of scope, has no row). Each row a radio
  (one tab stop, ↑/↓/Home/End choose, the chosen row focused when the dialog opens) with its drawn glyph (`RegModeGlyph`:
  the official `modeIcon/*` are 21–35 px), the crosshair pair, the name and code in the mode's colour; the chosen row a
  banner with 「当前选择」, the rows above it grey (the recording), a strip per row at the right edge; `RegListFocus` centres
  the chosen row on open and on every choice (the list's half-height spacers). The bottom bar shows only this remake's
  facts — rounds and 隐秘核心, the battlefields, the mode text, the bonds it leaves out — never the official 认证获取效率 /
  模拟强度 / 奖杯获取效率; the start plate (`confirm_btn_bg` past its right edge) reads 开始模拟 or the room's 确认,
  the other doctors get 由创建者选择. Alphabetic scripts get smaller names (`data-script`); short screens 1.5rem rows, one
  line of facts and capped text.
- **成就统计** (`AchievementDialog`): in 规程's season the official dark red banner with `bg_season_on` faint behind it and the
  `common_title` lockup (its name as text without the art); every block below unchanged. Both looks.
- **协议数据库** (§37.403; `screens/protocolDb.js` draws it, `ui/protocolDb.js` holds the contents and the pure helpers,
  `css/screens/protocol-db.css` the look): the yellow plate under the 成就统计 card (`ProtocolDbPlate`: the sawtooth plate,
  `entry_anim_season_logo` in black with its glow cut off, PROTOCOL DATABASE; on screens ≤ 520 px tall a plate of the right
  column, as 成就统计's) opens a Modal after the recording: a panel over the blurred lobby, the `common_title` lockup on
  `bg_season_on` at the top left, tabs under it, the article at the right, × on the corner and the 卫戍百科 | 更新日志
  capsule on the bottom edge (tab lists, ↑/↓ and ←/→ with Home/End; `sp.pref.pdb.view` / `pdb.tab` remembered). The
  window names its own teal (the 规程 lobby repaints the theme's mint red). 卫戍百科's four tabs (基础规则 / 模拟细则 /
  战斗细则 / 协议规则) are the official page's text, transcribed word for word from the recording (the official page is a web
  view, `act_auto_chess_web_state`, with no text in the client or the tables), its highlights as the game's own
  `<@autochess.dgreen>` markup; each section shows the matching 玩法说明 page (stretched back to 16:9) [ASSUMED: the mapping —
  the official page shows re-drawn crops], none where the official picture is not among the nineteen. 更新日志: a timeline of
  首页 (the lobby's ground in a frame with the logo, wordmark and lockup) and the version's entries (`UPDATE_LOG`: 序列Ⅰ has
  协议开放 2026.11.8); an entry's sections (盟约调整 / 策略调整 / 敌人调整) each a 新增 / 轮替 table and groups of cards —
  bonds with their members tier I first, 激活所需人数 and the plain `desc` lines; strategies with their `desc` lines and
  初始生命值 only where it changed; leaders with their handbook abilities (隐秘核心 a heading line); the new 战术特训敌人 — from
  the version's own data (the official log words strategies more vaguely [ASSUMED: the data's wording]); 快速前往 lists the
  sections and groups to jump to [ASSUMED: never opened in the recording], ↑ goes back to the top. The lists are checked
  against 第二期下半's and 规程's data by the unit test (new / gone / changed, the 初始生命值 flags). 第三期下半 (the
  2026-12-02 update) shows 调整 1.0.1 (2026.12.2) above the same 协议开放 [ASSUMED: the title, PRTS's — the in-game one is not
  published]: PRTS's transcription in its sections and order (盟约调整 / 策略调整 / 预设干员调整 / 干员特质调整 / 装备调整 /
  敌人出场调整 / 模式参数调整), each list under its mark (新增 / 增加 / 轮替 / 移除 / 调整 / 变更). The changed bonds and
  strategies are cards led by what changed (PRTS's lines, ↗ up / ↘ down / ⇒ replaced coloured); operators are rows of tier,
  name and 盟约 from the data with their 特质 (garrisons.json, the elite's numbers after a slash where only the numbers
  differ, else the elite's text on a line of its own) or a line of what changed; the rotated operators greyed (their art by
  charId: their chess ids belong to others in that data), the 盟约调整 table (等阶 | 干员 | joined | left), 定期存折's row,
  the enemy taken out of the draw, the parameter lines. Where PRTS and the data disagree the data wins (归溟幽灵鲨 Ⅳ,
  隐德来希 Ⅴ, 耶拉's “不眠雪山”, 折光's 层数, 承曦格雷伊's items); the unit test checks the entry against 第三期上半's and
  第三期下半's data (the bonds, strategies, roster, membership, 特质 rows, passbook and enemy that changed).
- **Every 盟约 version** (§37.406, the owner's request of 2026-11-30): a 协议数据库 tile under the 成就统计 card in the hub's
  own style (`HubTile`, `data-testid="db-tile"`; on short screens `ProtocolDbPlate` `compact` `look="covenant"`, the white
  plate with a book in the glyph square) and the bottom-left 更换主题. The window there wears 盟约's title (the lobby's
  emblem, 卫戍协议：盟约 and the version) on a teal glow (`data-family="covenant"`) and shows 卫戍百科 alone — the official
  page without its 规程-only blocks (`wikiBlocks(tab, 'covenant')`: 规程等级 and its cross-level unlocks, the two core groups
  and the coreless rule, 序列 and its periods, 个人模拟 / 极速模拟, the 自选编队 rules, 关键目标) and with 盟约's draw line
  (the briefing legend's 阵容不完整 rule) [ASSUMED: the selection]; no 盟约 version has an update log, so no switch.
With `classicUi` on, the 规程 lobby keeps the classic cards, 选择模拟协议 with its numbered cells (also in a 规程 room) and
干员调配, and no lobby (规程 or 盟约) has 协议数据库 or 更换主题 (the top bar's 玩法说明 stays in both looks); switching the
setting writes `sp.pref.loadout.view` null so 干员调配 opens on the setting's default view.
Tests: `test/ui/regulation-lobby.test.js`, `test/ui/protocol-db.test.js`, `gameLogic.test.js` (`classicUi`),
`lobby-hub.e2e.test.js` (规程 desktop, two phones, 经典界面, 协议数据库 on a desktop and a phone).

### 规程 theme screen 「更换主题」 (§37.404)

`screens/themeScreen.js` — a full-screen overlay (`ThemeScreenHost` in main.js, `css/screens/theme.css`; the pure pieces in
`ui/themeScreenModel.js`), after the owner's recording of 2026-11-30 (video 1, 3:25–4:44). It opens from the lobby's
bottom-left 更换主题 (`ThemeEntry`: 规程 and every 盟约 version outside 经典界面, §37.406) and from 设置 → 界面主题's 更换主题
(the dialog closes first; its cards, import and delete stay); a route change closes it, the back plate and Esc leave a
sub-view first. Under the list, 导入主题包 (ours, §37.407): a `.zip` imported as 设置 → 界面主题 imports it
(`uiTheme.js importThemeZip`: this device only, in use at once), then chosen in the list; the bar says 已导入主题「…」 or
why not (`ui/themeImport.js packFailText`). The paid official 可露希尔 theme stays out of the repository and the packages:
it is such a pack, imported by its owner.
- **Browse:** the chosen theme's preview (the pack's preview.webp, the official `skin_pre_*`; the built-in look shows
  ac_n_initial's art, a named plate without the local art [ASSUMED]); down the right `themeEntries` over `themeCards()` — the
  built-in look, the installed official packs, this browser's imports — under 更新时间, newest first or the exact reverse
  (`sortThemes` [ASSUMED]), a radio group with ↑/↓/Home/End; the white select frame and the official applied mark; the bar's
  name and description, 卫戍语音 (a theme with voice lines), 效果预览 and 设置主题 / 已设置 (`uiTheme.js applyThemeChoice`,
  which 设置 → 界面主题's 使用 calls too).
- **效果预览:** the official board (`variant_skin_effect_preview_map`) and the effects the pack has (`packEffects`: a banner needs
  its prefab and its controller clip, 最终攻势 the top bar's hud_boss, the badges an avatar prefab — the theme's own, else
  ac_n_initial's, as in a match), in skinEffectPreviewDict's order with its icons. A tap plays the effect's scene
  (`EFFECT_SCENES`, the pack's effect_preview_config) with the match's own components and the pack's own clips: `RegHudBand`
  in the scene's settled state, `RoundPopup` on the round_start, `RegRoundResult`, `RegHelpBattle`, `RegYourTurn` with
  `RegCountdown`, the avatar badges, and the goal plate `RegGameStart` (`banner/game_start`, drawn nowhere else: a match keeps
  its 协议启动！). The stage's `contain: layout paint` keeps the banners' fixed `.mpop` on the board. 设置「主题动画」 off and
  reduced motion draw them still, as in a match. The built-in look plays ac_n_initial's pack [ASSUMED: the official default
  theme; a match keeps the hand-made bar and plates]; a custom pack shows its banner pictures (`bannerEffects`); one with
  none says so. An official pack with `sprites/special_desc_trap.webp` (可露希尔's: the theme bundle's
  `arts/effectpreview` picture of its shop trap `trap_2000_acclsr`; the model itself stands on the match board since §37.456, THEMES.md) has it on the board
  through every effect at the official `img_special_desc_trap_temp` place (`PREVIEW_TRAP_BOX`, fractions of the
  973 × 522 board), above the board and under the HUD, the avatars and the banners.
- **卫戍语音:** the theme's background art (a custom pack's preview) and its lines in the official trigger order with the
  official titles (`voiceRows`: one title per trigger, numbered when a title has several lines), each played at the 干员语音
  volume by `uiTheme.js playThemeVoiceLine` (another tap or line stops it). The official 语音已设置 is left out: the voice
  belongs to the theme here [ASSUMED]. The lines are the player's 语音语言 dub, as a match speaks them: a theme's
  `voiceLangs[<lang>]` line where it has one, else its Chinese `voice` line (`shared/uiTheme.js themeVoiceLines` /
  `themeVoiceIn`; an official pack whose theme.json predates `voiceLangs` speaks the voice/<dub>/ files it has beside
  voice/, `derivedVoiceLangs`; docs/THEMES.md "Dubs"). 可露希尔 has Chinese and Japanese, 乌萨斯齐心团 Chinese only
  (the official SINGLE pack), 卫戍协议终端 no voice.
Sizes are the recording's (1 px = .01rem at 1920 wide); short screens keep 44 px taps and capped text [ASSUMED: sizes, colours,
the backdrop]. Tests: `test/ui/theme-screen.test.js`, `test/ui/theme-screen.e2e.test.js`.

### Deploy animation replays (§31.8)

PR #416 by @Cromemadnd. A prep piece that lands plays its Start clip again with its landing sound, once per landing
(`render/units.js UnitView.land`): the sound its battle deployment makes (`audio.js deployCue` → `deploySfxUrl`, its own
ON_UNIT_BORN file else b_char_set / b_char_tokenset) through the SFX volume and mute, in landing voices of its own
(`LAND_VOICES` 3 at once [ASSUMED], a 160 ms cooldown per piece, not the battle limiter): a landing over the cap takes the
oldest one's voice (a 30 ms fade) instead of being dropped, so every landing of a round start is heard though most share
the 1.41 s b_char_set; the field view fetches the generic files ahead (`warmLandings`). A piece whose
Start still plays (on its model, owed to a model still loading, or cued less than a clip ago) keeps it and sounds nothing
more. Only an idle prep piece lands, never a battle unit or one attacking, dying, dragged or in another clip, and nothing
lands in a hidden tab. Battle deploys keep the silent `onDeploy`; audio.handleBattleEvents sounds them.

- Round start (the maintainer's confirmation from official play, 2026-10-13): during 回合开始 the own board's pieces land
  one after another in deployment order — operators by column from the left, top to bottom within a column, then the
  summons (`ui/gameLogic deployOrder`, the order of Battle.start) — `DEPLOY_REPLAY_MS` 50 ms apart [ASSUMED], chained
  timeouts (`render/app.js replayDeploys`). `screens/game.js` asks once its field-view wiring has run and marks the round
  only when the view has taken the sequence (`roundStartReplay`): a view or board not built yet is asked again during
  回合开始, a resync or re-render of the same round replays nothing. Own board only: never a scouted or watched
  teammate's board, a spectator seat, an eliminated player or the boss partner's half. The timers end with prep mode, a
  fresh prep scene and `destroy()`.
- [ASSUMED] (the PR author's account): an operator that arrives on the bench (a purchase, a reward, a grant) and a merge's
  elite land; so does a piece that a new state puts on a board tile it was not on (from the bench, another tile, a swap),
  when that state arrives. Turning in place, a retreat and bench moves do not.

### Optional ammo and stored-energy counts (§31.9, §32.14.28, §34.3)

Selected-unit bond timers (#746, [§35.3](../history/0.3.2.md#353-optional-selected-unit-bond-timers-746)) are a separate
设置「盟约效果剩余时间」switch, default off (`sp.pref.settings.bondTimers`, only boolean true enables it).
The maintainer approved it on 2026-10-18. [ASSUMED] A convenience readout absent from the official HUD, like the
ammo count: labels, next-stack-expiry summary and upward rounding to 0.1 seconds are presentation choices.
Official `activity_table` → `activity.AUTOCHESS_SEASON.act2autochess.bondInfoDict` says Sargon stacks expire
independently, and Siracusa has deployment ASPD, equal-duration stealth and a separate ten-second post-stealth proc
window. Show Sargon's stack count + next expiry, and separate Siracusa rows; never a bond-wide Sargon countdown.
The card samples optional `b.snap.bondTimers` every 250 ms, holding the latest simulation values without wall-clock
extrapolation. Pause/speed, early removal, death, reconnect, spectators and watched fields follow the same snapshots
for in-page, Worker and server combat. No rows in prep, for expired effects or for dead/hidden/undeployed units.
The field's latest snapshot replaces the list (omission clears it); field re-entry discards stale metadata.
`shared/bondTimers.js` declares each exposed effect; currently only Siracusa/Sargon. No gameplay or golden change.

设置 →「显示弹药与能量数量」 (`ammoEnergyCount`) is one switch, off by default. It replaces 「弹药数量」
(`ammoCount`, PR #552 by @IceCodeNew) and 「秘术师能量」 (`mysticEnergy`, PR #636 by @zasx77771, GitHub #633).
The official HUD has neither number (the maintainer's decisions of 2026-10-13 and 2026-10-15). A saved profile is
read once: the merged switch is on when either old key was the boolean `true`; a stored boolean `ammoEnergyCount`
wins, and the old keys are not written back. [ASSUMED] that precedence, so turning the merged switch off stays off.

On, an operator's ammo bar carries `left/magazine` under it (`UnitView._updateAmmoCount`, the exact b.snap `ammo`
counts, extra rounds and refills included), centred in the bar's yellow; the rows under the bars move down by its
height. It hides with the magazine, in the prep view and after death. The simplified board has no ammo bar and so no
count. The same switch puts a 秘术师's `stored/cap` in the row stack under the purse (`UnitView._updateEnergy`,
b.snap `energy` from `snapshot.js mysticView`: `trait.stored` against `profile.storeMax`, zero included), in a violet
orb of its own; the element gauge moves down by its height. Allies only; kits with a store of their own (维伊, 黑键)
have no row. The official effect is the default display: with 设置「官方特效」 on, the same readout lights 深靛's
stored energies on the operator (§9 "Official battle effects", Skills) whatever this setting says.

### Plugin studio gameplay previews (§32.9.1)

Gameplay authoring uses a separate editor module per template under `public/studio/js/editors/`. DSL inputs are
structured controls with server validation; script source is read-only. Trial replays feed actual field metadata,
`b.snap` and `b.ev` shapes into `render/app.js`. The studio never executes author battle scripts in its page.
UI-widget previews use the same `pluginFrame` host as the game, with fake data and memory-only preview storage; all
frame sandbox, navigation and message limits remain in force. The room's settings form is manifest-driven and shows
normalized values from the room, read-only for non-hosts and during a match. Vanilla pages load no extra studio code.

Authoring checks (DESIGN §32.9.1): numeric fields display the shared official bounds and positive step floor; invalid saves are refused. DSL validation network failures are explicit, and saving revalidates the current spec before writing. Unkeyed studio state reads omit script source. Trial replay remains a data-only renderer feed; sandbox simulation runs in the same SES executor as a formal match. Forge and catalogue entry points remain available beside the authoring templates.

0.3.1 (§34.29) adds bond/item/trait/offers/rules templates with actual fields and official-name pickers. Full-draft
validation uses the existing keyed validate-dsl endpoint, ordinary folder checks and data-only composition; no new
plugin grammar or route. Reopen reads current document fields; save merges only form-owned changes, retaining
other fields/declarations/required permissions and their unchanged raw JSON bytes. Validation, unsaved trials and
save check the complete merged folder before writing. Their dummy/wave/duel trials add an explicit
single-holder prep event and active-bond/equipped-item fixture [ASSUMED], plus real Match offer choice, refresh and
virtual-clock timeout with before/after feedback. Bond income/refresh and trait gain/deploy use their own hook
vocabularies; Auto selects the first prep rule or roundStart [ASSUMED]. Rules trials compare real refresh, prep
loadout, morph equipment and unequip actions with vanilla; replay carries actual equipment/loadout and morphPairing.
These fixed bounded fixtures are [ASSUMED], not a full economy/room;
golden scenes and the independent vanilla console keep their previous behavior. New UI uses the four language packs.

Presentation authoring (§34.30): theme, notices, fx and skins each have a template and form. Theme applies only
validated tokens to the studio root and restores the previous inline declarations on unmount [ASSUMED]. Notices
preview uses the announcement popup's localization and plain text. Skins previews use the actual picker rows and
fallbacks; file-slot changes hydrate the form before subsequent saves. FX drafts use the existing trial replay in
both board modes; locally indexed borrowed official effects remain 3D-only. All four forms hydrate current declarations
and reuse the gameplay authoring delta merge. Form saves require complete folders and staged media to pass strict checks;
invalid retained content is refused with contextual errors, without requiring gameplay data for cosmetics. FX images
are saved with their form; default bindings use the equipped skill. Unsupported summon carriers are refused [ASSUMED].
Skin uploads isolate shared paths, including Spine, and validate bytes before replacement; numeric directory suffixes
are [ASSUMED]. Skin slot uploads and the files PUT route use a no-new-problems strict gate (code + where/file),
allowing incremental missing-image repair; each uploaded file must validate. The 0.3.0 slots keep writing directly. Every PNG encoding is inflated to its exact scanline size, including Adam7,
with a 256 MiB raw cap [ASSUMED]; only declared FX sheets (inline/file overlays; upload checks ignore extension case) use the
2048px non-interlaced 8-bit RGB/RGBA subset. Candidates hardlink unchanged files (clone-copy fallback) after refusing
all links; only changed files face upload limits, with aggregate limits checked on the candidate. [ASSUMED] Hidden
`.sp-studio-*` candidates inside the real plugins directory share its volume and are excluded by registry scanning.
HTTP link staging and complete checks use bounded children (two concurrent, 20 seconds, 512 MiB heap [ASSUMED]);
cleanup runs on every outcome. Changed media commits before plugin.json with rollback. FX reads merge into the
latest draft and disable save while pending. Trial bodies match the 160 MiB authoring limit; staged replay PNGs
are embedded for the replay lifetime (8 MiB compressed image total inside the 16 MiB result cap [ASSUMED]).
No new route or gameplay rule is introduced.

### Combat metrics (作战统计) — ported from the xinhai-ai fork

设置 →「作战统计」 (`combatMetrics`, PR #618 by @robll-v1) defaults on in this extension; an explicitly saved false stays off.
The official HUD has no such panel. Off, the corner button is not rendered and `trackCombat` is not called (no `damaged`
hook, `battle.heal` is not wrapped). On, the corner's 作战统计 button (`gm__metrics`, `ui/combatMetrics.js`) opens a
modeless panel over the running battle: the fight keeps playing behind it, ✕ / Esc closes it, and the next frame's
prep keeps it usable.

`battle/metrics.js` (`trackCombat`) attaches in `prepare` only when the setting is on and the host is in-page.
`screens/game.js` pushes the switch with `setCombatMetrics` (the runner does not import the settings store). A
gameplay-plugin room (`room.content.vanilla === false`) simulates in a Worker: the page holds wire state only (time
and ids, no `damaged` hook and no `heal`), so the meter is not attached and the button stays hidden. A cosmetic plugin
keeps the vanilla content set and the in-page host, so the meter still runs, and so does a room of another official
version (DESIGN §35.23: its set is data only and runs on the in-page host). A `hud.right` ui-slot is a separate node
and is not gated by this setting. Turning the setting off mid-battle detaches the hook and restores `heal`. Turning it
on does not backfill a battle already prepared ([ASSUMED]: the hooks would have missed damage already dealt); the next
battle prepared after the switch is the first one counted.

`combatMetrics({ scope: 'battle' | 'match' | 'last', ownerId })` sits beside `currentBattle()` on the runner. A row is one
operator: the effective HP the sim's own counters lost (mitigation, silent damage and DoTs included; overkill, element
gauge fill and friendly damage excluded), the HP a heal actually restored (overheal and shields excluded), the local
battle seconds, and dps / hps; the bar under the name is segmented by damage type (物理 / 法术 / 真实 / 元素) and rows
sort by damage. Same-name operators merge per player (`combineCombat`), summons count toward their owner, and the panel
passes `myId` — it shows the own player only. 本局累计 keeps the last snapshot of every locally simulated battle
(evicted replicas included; a replayed battle replaces its snapshot, never adds a second) until the match really
restarts (a new match / a rewound round); a new round's prep clears only 当前战斗. 上一场战斗 reads the most recent battle
that ended: the finished battle still on screen at RESULT ranks above the snapshots 本局累计 remembered for earlier
rounds, a running battle is never 上一场 (it is 当前战斗), and a snapshot replaced by a later replay with more seconds
takes the latest slot again. With `ownerId`, snapshots whose `owners` do not list the player (a watched or evicted
replica of someone else's field) are skipped instead of winning the order. Its snapshots share 本局累计's reset. Nothing here is sent to the server or
enters b.progress / b.result, and a tracked battle's result and rendered events are byte-identical to an untracked one
(test/match/combat-metrics.test.js, test/match/runner.test.js). Ported from [xinhai-ai/Stronghold-Protocol](https://github.com/xinhai-ai/Stronghold-Protocol)
(其公开部署分支，作者 @临夏俨然) with thanks.

The card's own scale is the desktop one (12–16 px text, 340 px wide), which on a phone in landscape is out of the HUD's
scale: `theme.css` clamps `1rem` at 40 px there, so in-match text is 6–7 px, while the ported card kept its desktop
pixels and took 40 % of an 844 × 390 screen at twice that text size (GitHub #817). Short touch screens
(≤ 600 px tall, coarse pointer — phones, not tablets) therefore get the HUD's proportion instead: 9–12 px text, 24 px
thumbs, 36 px touch rows, 300 px wide (`screens/game.css`); 设置 → 文字大小 still lifts every size through `--t`.
Desktop, tablet and mouse-driven windows keep the original sizes.

### Forge compact metadata (0.3.1)

Forge import (CLI and the studio's explicit preview/import) and setup's startup/update gap preparation fetch missing
official tables only when out-of-roster operators need them (maintainer decision 2026-10-17, §34.33). The cache uses
the voice indexes' source/mirror policy; offline flags refuse downloads and failures retain the reported local fallback.
The studio's offline box clears the previous report and applies to preview and confirm. Gameplay never fetches tables.
The table set, validation limits and installation options are specified in [PLUGINS §16](../PLUGINS.md#16-forge-import).

Compact operators may declare `chess.hidden`, explicit `chess.ids.normal/elite`, exact `art.assets` and official
`origin` references ([PLUGINS §16](../PLUGINS.md#16-forge-import)). Hidden records remain addressable for grants,
but never enter shops, visible handbook/loadout lists or owned DIY selection. Explicit pair IDs drive upgrades.
[ASSUMED] Provenance is descriptive only, hiding applies to both forms and both identities, and borrowed voice
preferences belong to the borrowed bank. Evidence and migration: [0.3.1 history](../history/0.3.1.md).

[ASSUMED] One installed lang plugin may overlay each built-in language, in sorted plugin order; supplied UI/game-text
keys override and missing/invalid entries retain built-in text. Scope remains browser-local choice, independent of
room content and simulation. Pure geometry SDK helpers return frozen values and accept at most 1024 range cells.
Forge UI mounts without an equivalent slot require an explicit manual-adaptation report, separate from script copying.
Art/audio templates ship original CC0 sample media; the studio fills the target's first editable slot [ASSUMED].

### Finished battle presentation

The field view receives an explicit completion signal (`finishBattle`): the local runner's `done`, or the server's public field `live: false`. Missing snapshots and solo pause never imply completion. After rendering the final buffered snapshot/events, surviving units return to idle with temporary crowd-control and skill pose flags cleared for presentation only, retaining flight, stealth-driven forms and other persistent flags; knocked-out/dead poses remain. Official and plugin persistent effects stop, while one-shot effects advance on the presentation clock and are removed after at most two presentation seconds [ASSUMED]. Studio playback continues to use its external clock, including zero-time paused frames. This does not tick the simulation, delay results, or change golden outcomes.

The four-star Theresa mote ring follows the game clock (including pause and speed), converts its y-up offsets to
Spine display coordinates, and is recreated on model swaps. Its S2 radius of 2 tiles is [ASSUMED] from outside_radius;
the hidden five-star orbit is unchanged (PR #576).

The active-bond strip scrolls with the keyboard, touch, mouse drag or wheel. A fading edge signals more entries
(§37.201). The strip's .08rem clip padding has matching negative margins to preserve the discs' and names' height.
Prep and Final Assault prep keep space for the HUD relative to the field host and safe-area insets.

从局内顶部盟约列表打开的卡片左右居中，宽度随视口调整。成员区沿用原有缩略图和库存网格。点击卡片外部或再次点击同一盟约图标可以关闭。

Outside presses dismiss match detail cards, bond popups and the selected-piece underframe (PR #792, §35.93).
The detail card and bond popup retain selection while used, so pointerdown cannot move a card before its click.
Other HUD controls, including Settings, still dismiss them; after closing Settings the player selects a unit again.
Field presses retain the existing origin rule: field-unit cards close, while shop/reward/bond-member cards stay (§35.110).

Attack pacing (PR #729): UnitInfo carries the actual attack interval in game seconds. A `rate` event after the ally
phase and before projectiles carries changes; its baseline is seeded by birth info. The renderer looks ahead through
the attack tick, including a rate later in that tick, without borrowing a later tick’s value. Its 0.2–6 second display
window is [ASSUMED]; damage, attack timing and targeting are unchanged.

Skill model fallback (#786, §35.90): when facing up, a skill with an authored Front clip and only an attack fallback
on Back uses Front through the skill clip and ending. Back-authored skills keep Back. [ASSUMED] This model choice
is presentation inferred from the available animation roles; simulation facing and targeting do not change.

### Independent upstream and extension release notices (§36.5)

Settings `upstreamReleaseNotes` and `extensionReleaseNotes` both default to true, with stored false preserved. The game loads upstream notes keyed by APP_VERSION from the installed CHANGELOG.md and extension notes keyed by RELEASE_TAG from LOCAL-CHANGELOG.md. Each has its own acknowledged version. First visits establish baselines; legacy extension tags seed the upstream baseline. An enabled changed source opens one dialog; available enabled sources appear side by side on desktop, stacked below 700 px. Close/Esc acknowledges displayed sources only. Disabled sources retain their previous baseline. No external update check or installation occurs.


### Room convenience controls (2026-10-25)

The bottom gear contains six convenience checkboxes. Defaults are on/on/on/off/off/off in bench equipment, untimed solo, prep loadout, unequip, morph enhancement and independent equipment-row order. The last choice is labelled 独立装备区 and enables five permanent equipment slots in covenant versions; regulation already supplies them. When the loaded room version has native `equipHand`, this choice is checked and read-only regardless of the stored preference or plugin setting; returning to a covenant version restores its stored choice and existing permission gates. Subscribe to config changes so a version switch updates this state. Untimed solo is read-only in co-op; its stored preference applies on applicable solo versions. Non-hosts, offline clients and started rooms cannot edit. A plugin-controlled choice shows its effective value read-only. The options panel scrolls within short screens; checkbox dimensions do not shrink with long descriptions. The duplicate footer untimed checkbox is removed.


### Extension appearance settings (2026-10-26)
### Regulation custom squad confirmation

The roster is arranged in compact portrait cards with the operator's profession, configured skill and module, and
alliance marks. Each tier has its own selection count and remains visible with no configured candidates. Both tiers
start at zero. The same confirmation button submits the selected slots, including an empty list. A human who has
not confirmed when the countdown ends brings an empty list. Autoplay and bot seats keep their own selection
policy. The initial count and tier layout are visible in [BV1qvWi6tEd4](https://www.bilibili.com/video/BV1qvWi6tEd4)
(this round did not re-watch that recording or the silent clip).

### Studio class size limits (§37.17)

[ASSUMED] Cosmetic plugin folders may contain 512 MiB. Other classes retain 200 MiB and all retain 5000 files.
Studio aggregate writes and staged candidates enforce the manifest's class ceiling, using the incoming class for a
manifest replacement. Downloads and catalogue entries use the 512 MiB outer cap until the extracted manifest is checked.

### Appearance settings

设置 → 外观 is the shared heading for installed skins and personal cosmetic plugins. Both settings branches show 外观 / APPEARANCE; plugin classification and permissions stay unchanged. The installed catalogue currently has 146 operators / 224 outfits, all with a front-model record. Picture-only plugin support does not imply a shipped picture-only outfit.

### Settings groups and automatic release notices (2026-10-26)

Player settings are grouped into 常规与声音, 交流与更新, 战斗显示, 画面与性能, 界面与操作, 外观, and 资源与诊断. Groups remain expanded, with the same persisted preference keys and controls. The settings modal carries its existing settings-modal scope so responsive and touch rules apply. Enlarged touch targets for segmented choices, toggles and screen-fit steps stay within their visible boxes; a later row cannot cover an adjacent control.

Automatic release notices display only changed, enabled sources. One changed source shows one column, both show two; closing acknowledges only those rendered sources. Disabled sources retain unread changes. First-install baselines and legacy upstream-version migration remain unchanged. Manual 更新内容 history still lists all local records independently of automatic preferences and read marks. Companion cosmetic hints point to 设置 → 外观 in all language packs.

### Manual release history (2026-10-26)

The title, lobby and shared settings expose a permanent release-notes button. The installed /release-history.json contains separate upstream and extension histories in document order, including unversioned extension development records. Source buttons switch lists; native details expand each release, newest open initially. The dialog scrolls on small screens, supports Escape/close, loading, empty and retry states. Manual browsing neither reads nor changes automatic-notice preferences or acknowledgement keys. History prose remains Chinese; UI labels use every shipped language pack.


## 默认勾选与重启恢复入口修正（2026-10-26）

本段覆盖先前主机 AI 权限“默认关闭”的历史描述：主机控制台“允许房主开启观战接替 AI”现在默认勾选；保存的 false 保留，无保存值时 SP_AI_TAKEOVER=0/false/no/off 可显式关闭。该设置只授予权限，房间本身仍需房主手动开启接替。

重启恢复管理器本来默认启用，但进程入口丢弃 runMain 传入的 recovery:true，造成普通启动没有管理器，控制台被 disabled。修复为完整转发启动 options；正常脚本/直接 Node 启动后默认勾选且可保存开关。显式程序化 recovery:false 和更新安装探针隔离保持不加载旧局。已保存恢复关闭不被覆盖。运行中的旧进程不会被源码热补丁改变；本轮不强制重启活动服务。

验证与四角色补充位于 E:/Stronghold-Protocol-v0.3.3/.cache/default-recovery-20261026。完整 CI/golden 未作为本轮前置，按专项真实结果记录，不引用旧通过替代。

### 更新内容弹窗手机适配（2026-10-26）

沿用公告栏的界面文字比例、窗口宽度与安全区边距，更新内容弹窗改为自适应动态视口；窄屏/矮横屏自动单栏，上游与扩展切换按钮可换行，标题和关闭栏固定、正文独立触屏纵向滚动。大字号和界面缩放下不挤出关闭按钮；手动历史、自动更新提醒与主机更新确认共享基础样式，控制台无游戏主题时保留独立字号回退。真实触屏用例覆盖 844×390、640×360、大字/75%布局、390×844 和模拟安全区，测试实际滑动、来源切换和关闭。

### 标题页框外信息行（2026-10-26）

公告与更新内容位于登录框下方的独立信息行。框内连接栏固定为上下两行：第一行连接状态与延迟，第二行玩法说明、设置、全屏三个工具；不再根据 online 状态临时增加控件。延迟徽标首次进入即保留，无测量值显示 --，有测量值显示实际延迟；数字预留四位宽度，连接文字不逐字折行。触屏按钮在布局内保留至少 44px 热区，较矮桌面窗口收紧徽标高度，为信息行与页脚留出空间。test/ui/title-return.e2e.test.js 比较两次大厅往返前后的面板高度和控件相对坐标，并覆盖空延迟及 9/31/99/999/9999ms；同时验证独立信息行、工具同排、按钮边界与点击命中。

### Console player access label (2026-10-26)

The local console room overview, waiting-room names and active player rows show a small secondary line below each human name: 接入：host while connected, 上次接入：host while offline, 未知 for unavailable metadata. AI names have no line. Long hosts wrap within the name cell. There is no extra column, detail section, link, domain summary or player-facing display.

## 导入、扫描与删除实例（2026-10-26）

- 导入已有实例：点击窗口右上角「导入已有实例」，选择同时包含 package.json、server/index.js、scripts/launch.mjs 和 scripts/host-launcher.mjs 的项目根目录。不要选 ZIP、server 子目录或只有 EXE 的目录。导入只登记原路径，不复制、不升级、不启动服务；已登记目录不重复添加，已有在线实例优先沿用经鉴权核验的端口，否则分配空闲端口。
- 「扫描本机实例」后台检查本机固定磁盘，以及当前已登记目录和默认安装位置，按本库包名与上述文件组合识别。结果展示完整路径，支持多选后「导入所选实例」。可随时取消。扫描跳过系统目录、node_modules、.git、.cache、bin/obj、无权限目录及目录链接；最多 100000 个目录、32 层。故不能保证发现全设备所有副本，未发现的目录用手动导入。
- 「移出列表」仅取消登记，保留文件与后台服务。「删除实例」将整个目录（含存档、配置、日志、素材）放入 Windows 回收站，并从列表移除。明确确认后才执行；运行中、无法核验的运行记录、包含其他已登记实例、含目录链接或当前启动器所在目录均拒绝删除。先正常停服，先备份需要的数据。可在回收站恢复目录后重新导入。
- 扫描与删除不会强杀进程、不会自动导入扫描结果，也不会启动服务。实例列表仍保存到原 instances.json。新增详细提示在部分非中文语言包中暂用英文，主要操作按钮已本地化。

## 索引发现替代全盘扫描（2026-10-26）

此节取代上一节的“扫描本机固定磁盘”。现在主入口为「刷新实例索引」：安装/导入实例保存偏好时，以及使用新版服务启动时，主动写入当前用户 LOCALAPPDATA/StrongholdProtocol/discovered-instances。每个绝对目录对应一个 SHA256 命名的 JSON，独立文件原子替换，不把所有进程写到同一个列表，不包含管理 token、密码或控制台地址。关闭服务保留目录索引；实例删除后移除索引，外部删除/移动产生的旧路径在读取时过滤。

启动器打开时读取该目录及已登记实例，不枚举安装目录；目录观察器在新索引到达时刷新候选。候选仍需用户选择导入，索引不是在线状态证明，服务控制仍走原凭据鉴权。

旧版本、从未运行/导入过的任意离线副本不会凭空登记；首次选项目根目录导入即可。文件搜索功能已按维护者要求移除；旧目录请直接导入。索引跨进程协议由 Node 服务和 C# 启动器共用，新功能在本候选 EXE/服务代码中生效；旧服务需下次正常更新启动后自登记，不为此重启已有实例。

### 运行实例通过端口发现（2026-10-26）

「发现本机实例」现在同时使用监听端口和目录索引。Windows 启动时及手动刷新读取本机 TCP 监听表，按进程 PID 关联 Node 命令行，仅对绝对 server/index.js 入口且包名和必要文件校验通过的目录发送回环 GET /healthz；验证协议、应用版本及内容指纹，已存在的服务租约还核对 PID/port。不遍历整盘，也不从 1 到 65535 探测端口。不依赖旧服务安装新版索引代码，现有 v0.3.1/v0.3.3 已可识别。

结果包含真实游戏端口和版本；管理控制仍由原有实例凭据验证，端口发现和健康接口不授予停服/删除权限，不启动或重启服务。查询有 12 秒总时限，每次 HTTP 响应最多 64 KiB，不跟随重定向，不经 HTTP 代理。系统查询不可用时显示说明并保留索引/手动导入。使用相对入口、其他用户进程信息不可见、容器/WSL 内服务等不能保证识别，仍可手动导入。

停服实例没有监听端口，由索引补齐；从未登记且已停服的旧目录仍需首次导入。不提供文件搜索入口。端口识别不改实例登记或用户配置，选择候选后才导入。

### 移除文件扫描入口（2026-10-26）

按维护者要求，移除「搜索指定文件夹」、扫描取消按钮的扫描行为、递归 Scan 实现和测试工具的 --scan-roots 路由；默认安装目录子文件夹枚举也移除。当前仅通过系统监听端口/进程身份及已有实例索引发现候选；保留「导入已有实例」直接选定根目录。收起按钮只关闭候选列表。已停止、从未登记的旧目录需要手动导入一次。

### 命名约定（2026-10-26）

- 程序文件统一为 StrongholdProtocolLauncher.exe；不再使用 Indexed、Ports、final 等功能或阶段后缀。启动器版本独立于游戏版本，当前沿用 csproj 的 1.0.0，不冒充新的游戏发布。
- 发布目录与 ZIP 使用 StrongholdProtocolLauncher-v1.0.0-win-x64（版本取 csproj），内部 EXE 保持固定名。build.ps1 自动生成带版本的平台目录和 ZIP，目录内有 README。
- 新实例目录默认按 server-01、server-02 顺序分配；实例显示名为 Stronghold Protocol · v<游戏/扩展版本>，端口由列表另行显示。不把 MODIFIED_FILE 等事务目录名展示为实例名称；精确匹配旧自动名称时在载入时迁移，仅更新显示名，保留 ID、Root、Port、Mode 和选中状态。用户自定义名称保持原样。不会重命名已有安装目录或重启服务。

### 控制台同时更新 Windows 启动器（2026-10-26）

同版修复素材会保留启动器。Windows 控制台升级或回退程序时，若 Release 包含启动器附件，在游戏包准备后继续下载启动器。要求同一标签的 Ed25519 签名和 SHA-256；附件损坏、未签名、路径或 EXE 格式异常在停服前拒绝。非 Windows 不下载，旧 Release 无附件保留原版。

安装目标为游戏根目录 StrongholdProtocolLauncher.exe，以及新版启动器在所选实例 logs/launcher-location.json 自行登记的绝对路径和精确哈希；不扫描任意 EXE。游戏和启动器共用更新备份，失败及手动回滚同时恢复；原先不存在的根目录 EXE 回滚时移除。

EXE 占用或暂不可写时保留已验签载荷和受保护备份，控制台显示等待关闭。独立后台进程重试最多30分钟；服务器下次启动恢复未完成队列。不会强杀启动器或为此停止玩家服务。超时、权限、路径移动及目标被改写等情况不冒充成功，应检查状态、关闭启动器并正常重启服务后重试。

独立位置登记需要新版启动器实际运行一次。旧版1.1.0不含此登记逻辑，已发布 v0.3.3-extended.1 的旧更新器不会凭空获得此能力；首次先升级更新器代码，根目录 EXE 从后续控制台更新开始同步。放在其他位置的旧 EXE 首次需换用支持登记的新版启动器。现有 Release 标签和附件不覆盖，本节功能随 v0.3.3-extended.2 发布。

### 启动器独立自更新（1.2.0，2026-10-26）

顶部「启动器更新」不依赖游戏实例、Node或控制台运行；启动器启动时只自动检查正式Release，不自动下载安装。按启动器附件的独立版本比较，仅提示更高版本。用户点击下载并确认后，以同一游戏Release标签绑定的Ed25519公钥验证SHA256SUMS和签名，再核对ZIP哈希、路径、EXE格式。使用NSec.Cryptography 25.4.0/libsodium实现验签，相关许可随启动器附件提供。

准备完成后从临时目录启动同版辅助进程，辅助进程重新验签并确认就绪，等待原启动器退出后替换原EXE并重新打开；仅重启启动器，不停止任何游戏服务器。目标字节被其他进程改变、验签失败或重启失败时拒绝覆盖或恢复旧EXE，结果和previous.exe保留在本用户StrongholdProtocol/launcher-updates/update-*目录。权限失败不会静默提权。取消下载保持原EXE不变。与控制台更新共用目标EXE.update.lock避免同时替换。

目录关系：控制台更新总能处理游戏根目录启动器；实例外启动器只有在新版实际运行并将自身绝对路径/哈希登记到实例logs/launcher-location.json后才可由该实例控制台同步更新。同目录不是必要条件。独立自更新直接以当前运行EXE为目标，放在其他文件夹也可用，不依赖任何实例位置。

旧版1.1.0不具备自更新和位置登记能力，需首次手动换用包含此功能的新版本；之后使用启动器自更新。现有已发布v0.3.3-extended.1和1.1.0附件不覆盖。本轮功能随 v0.3.3-extended.2 和启动器1.2.0发布；旧版本附件不覆盖。

### Title connection controls (2026-10-26)

The title keeps its connection dot, status text and optional online ping together; whole controls wrap inside the login panel instead of shrinking their labels. Returning from the lobby keeps the online session and adds the ping without vertical status text or overlapping controls. Touch buttons reserve at least the existing 44 px target in layout. [ASSUMED] Responsive presentation only; no session, matchmaking or gameplay changes. Regression: test/ui/title-return.e2e.test.js.


### Match avatar messages and phase actions (2026-10-26)

Avatar messages render in a sibling layer outside the scrolling team list. Position follows the full player card with an 8 CSS px gap outside its right edge, keeping the name and LP unobscured, bounded by the visible HUD/member area and above the shop. Scroll and resize remeasure it; an offscreen sender keeps a visible bounded message with a name. Expiry, notification settings and emote precedence stay unchanged. Prep-only loadout belongs below Ready in the top-right phase controls, retaining its readiness/spectator/rule gates. The unite-skip vote belongs below the clock in the same column, with count/status and unchanged eligibility/majority/settlement rules. [ASSUMED] Dock and gap are remake presentation choices. Regression: test/ui/match-layout.e2e.test.js (1920x1080 and 1366x768, normal text).

Bond-layer pops retain five responsive screen-space slots below the actual top HUD and bond strip. They reserve room for their rise, scale and glow, and fit their bounds on each frame including resize. Loaded icons retain their 46 px local size. [ASSUMED] Presentation only; no layer gain, sound or simulation changes. Regression: test/render/fxpop.test.js.

### 公开房间大厅（扩展 #12，2026-10-26）

规程大厅的「联合模拟」下并排显示「联机大厅」与「同盟模拟」，前者打开公开房间目录，后者选择创建同盟或密钥加入。经典界面和盟约仍可从同盟选择打开目录。关闭目录时会回到相应入口。搜寻中的玩家可以从主大厅的状态按钮重新打开目录。
公告和更新内容位于协议数据库下方。经典界面中位于成就卡片下方。窄横屏上下排列，图标和文字在按钮内居中。
大厅两侧功能栏等宽。右侧作战试算保留单独入口，「个人数据」汇总统计、导入导出和数据找回。设置弹窗在大厅内容之外渲染，遮罩盖住主题入口。
Hub 卡片和弹窗共用一条目录轮询，平时 10 秒、打开弹窗 4 秒；离线或隐藏时暂停，恢复可见立即刷新。
网络失败保留旧列表并提供刷新；加载、空列表、满员、进行中和观战席满分别表达真实状态。
加入与观战沿用原动作，复用 `useDialogFocus` 处理 Escape、Tab 和焦点恢复；手机横屏和大字允许内容滚动。
创建页与同盟设置复用原私密选项，开局后锁定；显示玩法版本、插件标识及真实容量。
来源、字段和检查见 [公开房间大厅](../PUBLIC-ROOM-LOBBY.md)。

### 本服真人匹配入口（2026-10-26）

联机大厅提供搜寻队友，沿用原难度选择和入房流程。
匹配进入等待室，准备和房主开始流程不变；停止后不自动重排。房间搜寻完全由服务端 matching 字段
控制，删除原每十秒重排的浏览器计时。取消按钮小屏保持可见；返回后首页显示可取消的队列状态。
按玩法版本和难度分队列，人数徽标只取当前版本可见散人队列数。详见 [真人匹配](../MATCHMAKING.md)。

### 同盟大厅统一搜寻（2026-10-26）

大厅的版本、难度筛选与搜寻/取消共用一行操作区，默认「不限版本」，难度沿用上次。搜寻时显示服务器时间
差与取消，禁用条件编辑，列表继续可浏览、刷新、加入和观战。关闭大厅不中断搜寻，首页简短状态按钮可返回。
统计数字缩为底部一行，保留自动刷新和手动刷新。同盟选择与创建协议页打开同一目录。现有房主仍在等待室按实际版本和难度招募。
详见 [真人匹配](../MATCHMAKING.md)，属于 `[ASSUMED]` 用户指定便利。

### 大厅不限难度（2026-10-27）

大厅难度下拉框新增不限难度，与不限版本独立组合；指定条件保留，入房后显示实际设置。
不限难度记忆于 lobby.matchDifficulty，不污染原创建流程的 lobby.difficulty 枚举。列表同条件过滤。
旧服务未声明对应匹配能力时禁用不限搜寻并提示重启测试服务/刷新；零房间仍可正常搜寻。
匹配不兼容提示版本/难度筛选问题，不再误称房间插件导致。沿用原横屏控件、列表及准备开始。

### 控制台登录与访问设置（2026-11-05）

主机控制台新增「访问与登录」分类，沿用独立端口和现有深色界面。登录页和远程访问均默认关闭；
开启登录页后，本机提供密码登录、跳过密码、无需旧密码设置／重置密码。非本机必须登录，且改密需旧密码。
开启远程访问先校验登录开关与已设密码，再显示完整管理权限和 HTTP 明文风险，倒计时 5 秒后允许确认。
取消恢复原开关，保存后立即生效。登录、读取、保存、失败、限流和无密码状态均有可读反馈；
独立退出按钮返回登录页，API 会话失效转回登录页。手机表单单列，风险弹窗支持键盘、Escape 取消及焦点恢复。
密码属于服务器管理工具，不加入玩家偏好或语言包。

登录页采用用户选定的「协议终端」构图：银灰标题栏、卫戍协议／盟约名称、项目现有的括号城堡 SVG、
深色侧栏与薄荷登录按钮。桌面左右分区，窄屏将侧栏收为访问状态条；重置表单在正文内展开。
当前访问类型由认证状态接口显示，读取失败不显示为本机。Novecento Wide 通过固定单文件入口加载，
缺少字体时使用系统回退；不开放其他受保护的字体或资源路径。

### 控制台跨版本回放与观察（2026-10-27）

大厅资讯栏120px布局下限随--sp-ui缩放，并保留32px触摸下限；宽度和列宽使用同一表达式。

控制台按注册表显示游戏版本，程序版本另行保留；汇总可选全部或指定版本。
历史回放复用 loadVersionSet 的数据及 bounds 校验并保留 version 标记，不能把所有 vanilla 清单当作默认版。
实时 room 同步 version/content/convenience/mode/difficulty，数据就绪后再挂载；监控墙仅查看。
领袖战确认后限时尝试，缺少共享血池时间线不升级为精确回放；合成/未完成输入仅查看。
伤害排行含普通和多轮联防，旧缺失字段不补算。见 [实现与验收](../CONSOLE-NEXT-RELEASE-FIXES.md)。

### 命名调配预设（2026-10-27）

[ASSUMED] 各玩法版本共用最多 20 个本机预设，名称去除首尾空格后为 1–24 个 Unicode 字符。卡片和列表共用选择器与保存按钮，宽度不超过 1100 px 时工具栏独立成行。手动保存，切换时可以先保存、直接切换或取消。删除预设保留当前配置。

- 按 `charId` 保存选中的技能、模组、潜能、练度和皮肤，可另选随机皮肤策略、锁定名单、持有状态及各版自选编队。空编队表示清空，空的未持有名单表示全部持有。旧预设缺省的字段保持原值。
- 名单范围可选全局、所选版本全部干员或独有干员。独有指其余版本均无该 `charId` 的可调配干员，需加载全部版本的名单才能筛选。只读当前服开放的版本。名单固定在保存时，随机策略始终是全局项。
- 导入时显示格式、来源版本、名单和可选字段。允许缩小范围，未选字段和名单外干员保持原状。先校验可用项，再复查阶段和权限，提交成功后同步。不可用的自选项经确认可跳过。对局中不能改持有状态，皮肤未安装时保留选择并使用默认外观。

预设库随个人备份迁移，损坏或超出可读版本的库保留原文。保存或导入失败时回滚已写字段。版本筛选与页面原有条件取交集，筛选本身不切换玩法版本。

版本兼容和测试见[扩展开发笔记](../LOCAL-DEV.md#命名调配预设2026-10-27)。

### 同盟策略与救援

同盟等待室每个 AI 席位有房主可选的策略下拉框；观战名单显示服务器实际上限并可滚动。队友救援开启时，联防结束后合格的真人收到目标按钮，待救者看到等待提示；救援成功不显示淘汰弹窗，未获救而被淘汰时仍显示。救援请求带对局和回合身份，结算及统计标记非官方；主机控制台也将救援对局归为自定义规则。

### 设置搜索、房间权限与新时装名片（2026-11-03）

主机控制台设置页提供名称/说明/关键词搜索，逐区域及逐房间配置行过滤；清空或 Escape 恢复所有项，
搜索不销毁节点或丢失未保存值，无匹配时显示反馈。房间默认配置统一为 18 行，每行包含默认值和房主修改权限，
头像、联防及观战接替 AI 合并到该表。创建页及房间页禁用锁定项，版本/插件规则继续限制可用功能；
大厅版本浏览仍可选择其他版本，创建时遵循主机锁定版本。独立模拟不限时选框显示真实配置值。
名片时装列表合并旧 `seat-art` 与已安装资产的图片条目，名称来自时装元数据；元数据记录本身不代表已安装。
选择经调配同步和服务端再次验证，其他队友与刷新后保持同一立绘；历史版本使用服务器当前共享的时装资源清单。
真人头像优先模式不改变局内 AI 的策略头像。

按用户进一步要求，真人头像会分享给同房间玩家与观战者；更新、移除、刷新及重连同步到等待室和局内组件。
账号编号和战绩保持本机存储。观战席上限改为可读的数字输入和确认按钮：支持清空及输入两位数，
编辑过程不发请求，不因无关房间更新丢失草稿；确认时校验 2–20 的整数。复选框的固定尺寸仅作用于复选框。

房间设置底部提供「恢复默认」，说明恢复主机配置并保留当前难度；确认后由服务器统一恢复所有可修改配置，
锁定项保持当前值。版本变化的投票条明确说明将同时恢复其余配置；拒绝或超时保持原配置。
非房主、断线、开局后或投票期间禁用恢复入口。设置弹层关闭再确认，重新打开时以服务端实际配置重建数字输入草稿。

### 盟约展开页卡池余量（2026-11-03）

顶部盟约展开页在成员姓名下方显示「剩余 N 张」，零库存以提示色区分，无限库存显示 ∞。
成员区标明「同组共享卡池」「个人独立卡池」或「个人卡池」；自选成员的数量来自自己的自选库存。
数字随同池玩家购买、晋升和出售更新，点击成员仍打开原干员详情；小屏有库存时按可读宽度自动换列。
自己的盟约显示本机接收的私有卡池；同组队友可复用共享的普通库存，但不能套用自己的自选库存。
其他组、独立卡池队友、纯观战或旧服务器未提供库存时隐藏数量，禁用成员不伪造为零。

### 商店与盟约详情的卡池余量（2026-11-15）

按用户确认的预览，规程及使用规程卡面的官方主题在角色卡下方常驻显示「卡池剩余 N 张」，
保留卡面内姓名、立绘、价格、晋升标记及两次点击购买；旧盟约卡面的原余量显示继续使用。
余量读取私有商店栏位的 `remaining`，缺失不补零，`null` 表示不限量（∞）；免费奖励不套用商店库存。
1–2 张与零库存使用琥珀色；零库存只提示卡池已空，已刷出的角色仍可购买。
盟约详情继续在成员姓名下显示同一所属卡池的余量，1–2 张与零库存同色提示，成员及余量文字最低 12px，
有库存时按至少 80px 的成员宽度换列；卡池范围、自选个人库存及观战隐私沿用前述约定。
这是用户指定的便利显示与排版 [ASSUMED]，不改变库存、购买、刷新或战斗规则。

### 玩家自定义立绘（PR #24，2026-11-03）

「更换名片干员」弹窗第一格为「替换立绘」，已上传时显示标记；支持更换、移除和取消。
导入页参照头像裁剪提供 1:2 取景框，支持拖动、滑块、滚轮、双指、方向键和重置，位置限制在图片边界以内。
确认后才将取景区域编码为长边最多 1536 px、WebP 优先/JPEG 深底回退、2 MiB 以内的图片，分享给同房间成员；取消不上传、不改变旧图。
房间席位卡仅保留带图标的「更换立绘」入口；「立绘调整」移入「更换立绘 → 替换立绘」，与图片预览共用拖动、滑块、滚轮、双指、方向键和重置，百分比显示当前缩放。
替换页左侧为 1:2 预览，右侧为取景和图片操作，下方为本机预设；手机横屏缩小预览，正文独立滚动、底部操作常驻。[ASSUMED] 用户指定的界面布局。
已有图片的调整即时保存本机取景并自动同步给同房间成员，点击「完成」返回名片选择；选入新图后切换到「上传裁切」，确认才裁切并分享，取消不覆盖旧图或本机取景。
普通干员原皮与时装也可在本人房间立绘上拖动、滚轮或双指调整，动态播放时仍可操作，拖动不触发更换弹窗。
官方立绘加载失败时按「所选外观 → 默认立绘 → 占位」回退，并以 1、3、10 秒间隔最多自动重试三轮；网络恢复或重新聚焦页面后可再次尝试。失败记录按房间、玩家和图片来源隔离，切换外观时重置，离开席位时取消计时器。重试时长及次数为本机界面恢复策略 [ASSUMED]，不改变外观选择或对局状态。
「更换立绘 → 立绘调整」提供相同取景预览及缩放、水平位置、垂直位置滑块，支持方向键移动与重置；原皮各阶段和每套皮肤分别保存在本机，刷新后恢复，并分享当前外观的取景。
选定干员原皮、皮肤或默认分配后自动打开立绘调整，完成后回到房间；单独的「立绘调整」按钮同时保留，方便再次编辑。刷新或同步已有选择不自动弹出。
本机取景缩放范围为 50%–300%，干员立绘和已上传图片的滑块、滚轮、双指及保存统一使用该范围。
房间里的本人立绘仍可直接拖动或滚轮缩放，拖动不会误开更换弹窗；刷新和重连保留个人图片。
在名片选择器确认普通干员、时装或「默认」时，先移除当前启用的自定义图，再同步干员选择；同房间成员同步切换，刷新后保持选择。
移除失败时保留当前图片与原干员选择并提示错误；本机预设槽不受影响，可以再次应用。
同房间成员实时看到变更，关闭显示或图片失败回到干员立绘，选策略的决策顺序名片同样使用自定义图；AI 不使用真人立绘。
局内头像和姓名的悬停提示只显示实际策略，预选盟约徽标继续常驻。触摸端只有展开或正在观察的队友行显示策略文字，不抢占观察点击。

头像和立绘各有 3 个本机预设位，按本机账号分别保存图片与取景；选择槽位只预览，点击「使用此预设」才切换当前图片。
保存不上传新图；覆盖和清空须确认，清空不改变正在使用的图片。立绘切换沿用现有同房间上传/同步，主机只保存启用的一张。
预设保存在浏览器 IndexedDB，刷新后保留，同源其他标签页会刷新列表；不跨设备同步，浏览器存储被清理后不保留。

### 表情弹幕（PR #25，2026-11-04）

信号条增加直接发送和表情设置两格；本机单选或随机，200 ms 内同一表情的点击合并为一条带数量的消息。
弹幕显示给发送者、目标及正在看该目标的玩家，联防所有玩家可见；切换观察对象回放其最近 1 秒记录。
主机可立即关闭弹幕、隐藏原有信号按钮或调整每秒上限，设置保存并跨重启保留。默认开启、每玩家每秒 20 张，
0 为不限；关闭弹幕后原有交流表情仍可用。降动效模式隐藏飘落层。[ASSUMED] 本地娱乐扩展，不改变模拟与结算。

## 动态立绘（扩展）

内嵌图片共用一个 WebGL renderer，大图至多另外一个；本机自动/静态偏好、首帧切换、离屏释放、后台停止、减少动态效果、24/30 FPS 与 DPR 1.5 的工程预算见 [实施说明](../DYNAMIC-ILLUSTRATIONS-IMPLEMENTATION.md)。新增单选组支持方向键和 Home/End。

设置使用默认开启的「动态立绘」开关，复用 `dynamicIllustrations: auto/static`，当前显式值优先于旧布尔别名。
关闭后内嵌图静态；预览显式播放显示临时播放说明。完整预览复用静态/动态取景：50%–500%、按钮/滚轮/双指、
拖动、比例、完整适配以及 +/−、方向键、0/Home；暂停、动作和静态切换保留取景，换外观重置。
动态预览按缩放提高实际画布分辨率，单边不超过 4096；内嵌图保持原 DPR 预算。
本机客户端的原生相机边界和额外动画轨从资源导出，防止使用包含离屏附件的 setup bounds 造成偏位。

2026-11-05 动态缺漏补齐：官方表声明的 27 套精二原皮与 74 套动态皮肤均进入可安装目录。
精二原皮补齐按官方高清图与对应头像/半身图匹配的骨架空间裁切；精二头像读取 `dynamicE2`，
房间显式选择 `#1` 保持普通立绘，`#2` 使用精二，自动分配也传递实际干员身份。
裁切来源与图像哈希保存在 `docs/research/dynamic-crops.json`；图像插件覆盖、静态偏好及上传图片继续优先。
新增外观复用既有仅替换图片的皮肤约定；Unity 独立粒子与特殊 `spDynIllustId` 变体仍单列，不等同于核心 Spine 动画。

## 客户端偏好默认值与修改权限（2026-11-05）

主机控制台「设置 → 客户端设置」列出 52 项局外客户端偏好，每项有默认值和「允许用户更改」，初始全部允许。
范围包含常规设置、语言、快捷键、屏幕适配、调配显示方式、个人外观/界面插件、皮肤随机与锁定、资源预载、
大厅背景及音乐、定期备份提醒。账号资料、干员技能/模组/持有/自选等玩家配置、历史与导入的文件内容不属于客户端显示默认值；
诊断、清缓存和导入导出是操作，不设强制默认值。

允许修改时，已有明确的个人值优先；只对未保存的字段使用主机默认值。关闭权限后立即使用主机默认值，
客户端禁用对应控件并说明原因。主机值与个人保存层分离，强制、刷新及修改其他允许项均不覆写个人值；
重新允许后自动恢复。个人存储保持稀疏，未设置的字段不会因为修改其他项而被写为主机默认值。
旧动态关闭值、部署缩放和弹药别名仍迁移，现字段明确值优先。

主机配置沿用 admin settings 文件，严格校验后原子保存，经 `/healthz.siteSettings`、`welcome` 和 `site.settings`
覆盖标题页、在线/重连玩家与观战者；连接恢复默认配置的主机时撤销旧强制状态。策略不写入浏览器存储，不进入战斗、
内容哈希或回放。自定义背景/音乐只引用各客户端自己的文件，缺文件和缺语言包沿用原回退；减少动画等系统能力约束继续适用。
字段目录为 `shared/clientPreferences.js`，保存/生效分层为 `public/js/clientPreferences.js`。

## Stardust 指定界面适配

等待室名片底图的「跟随预选盟约」覆盖各官方版本的核心盟约，包含规程新增的乌萨斯、伊比利亚和莱塔尼亚；客户端预览与服务器广播共用 `NAMECARD_BONDS` 映射，莱塔尼亚对应素材键 `leithanien`。手选底图继续保留，切回自动模式才跟随当前盟约；取消预选或缺素材时不绘制底图。

战场状态条默认开启（`settings.officialBattleHud`），商店人像突出默认关闭（`settings.shopPortraitFocus`）；两项支持服主默认值和用户编辑锁。策略页左栏显示数据绘制的小地图，三栏比例不变。等待室姓名牌底图默认跟随预选盟约，仅等待室绘制；手动选择及取景可同步。准备期本人盟约盘显示确定性预计叠层及来源。四候选简报使用独立确认名单摘要和完整选择弹窗，不挤压本局信息；每阶可明确选择 0–2 名，草稿可放弃，应用后才改变本人已确认映射，空选择不会触发默认回填。候选服务器声明 `diyBatchApply` 时启用清空和批量应用；旧候选服务器仍只能完整选择。详细显示、回退、隐私和兼容契约见 [指定 UI 迁移](../STARDUST-UI-MIGRATION.md) 和 [计划](../STARDUST-UI-PLAN.md)。

2026-11-06 动态外观状态修复：禁用/资金不足/补位/掉线/结算离开滤镜同时覆盖静态与动态图层，动画继续播放。公共干员详情跟随所点缩略图的本机皮肤，明确队友归属及公开清除优先级不变。表情气泡按实际头像与可见 HUD 边界定位；银灰不融冰裁切经官方图与首帧匹配重建。具体边界与证据见 [动态显示修复](../UI-DYNAMIC-FIXES-20261106.md)。

### 部署时按格子吸附（2026-11-06）

`settings.deploySnap` 为纯客户端显示设置，名称“部署时按格子吸附”，本库默认 `true`。开启时拖动模型位于合法目标格的中心；关闭时模型自由跟随指针，目标高亮、合法性、实际落格、朝向轮和装备规则仍使用指针下的格子。改变设置会刷新正在拖动的模型，即使指针没移动也立即生效。接入客户端偏好目录、服主默认和修改锁，强制值不覆盖个人显式选择；缺少旧字段保持开启。参考 Stardust `7f39464` 的同名 `deploySnap` 开关，其默认关闭，本库按维护者更正采用默认开启。使用本库既有指针悬停高度和合法目标计算，仅迁移开关控制，不替换拖拽控制器或模拟。


### 可选动态下载（v0.3.3-extended.12）

浏览器 `settings.preloadDynamic` 默认 false，独立控制动态预载及兼容下载，沿用客户端偏好与备份策略；播放开关独立。发布分包新增 dynamic，仅容纳 `public/assets/dynamic/` 下的动画与依赖；同目录 avatar、portrait、illust/illust-client 静态图片仍必需。素材索引/分包保留签名校验，显式可选清单只豁免动画引用，不豁免静态或其他素材。

控制台持久化 `logs/release-download-options.json` 的 `includeDynamic`；新装默认关闭，旧实例检测到已装动画首次默认开启。关掉时只走 lite＋缺失基础分包，保留已有动态文件；开关变化使已准备的不同范围暂存失效。之后勾选并修复当前版补装。原 v9/v10 更新器经全素材增量首次升级，之后才获得下载选择；旧版无独立分包时需完整素材。启动器 1.4.0 新装同样默认不下动画，已有实例用控制台补装。未安装动画的服务端清单视图省略不完整动态记录，静态皮肤图保留，生成源数据不变。

修复当前版本只替换已校验且发生变化的素材、字体与索引。源码目录、本地修改和未修改的发行版沿用相同范围，程序、依赖、安装清单和版本记录保持原样。下载选项只影响素材范围。升级前独立核对[必启动的迁移版本](../DEPLOY.md#本库控制台的增量链与素材分包)。

详细步骤与图示见 [特色图鉴](../FORK-FEATURES.md)。

### Regulation equipment row

The effective private `equipHand` flag (falling back to `config.version.rules.equipHand`) labels row 8 装备区 and accepts item-card moves within its five
slots. Equipment can be dropped on a unit to equip it; empty character-hand slots refuse equipment, and equipment
slots refuse characters/summons. The shop checks capacity in the offered card's row. The permanent row has no red
pending frame. The HUD, Ready reason and row label use private `stashCount`, with the auto-refill/expiry rule;
the stash itself is not drawn. Boss prep retains the same bench transform (row 8 → boss row 1, mirrored on the right).
Covenant rooms with the independent equipment-row choice off retain the mixed hand and visible temporary row.

顶部盟约卡片左右外侧提供切换箭头，按顶部列表的显示顺序循环浏览上一／下一个盟约；只有一个盟约时不显示箭头。点击箭头保持卡片打开，继续显示当前观看对象的盟约。

卡片在普通层数旁以金色显示「+临时层数」，顶部盟约栏则以金色显示两者合计。本人战斗结束后保留临时加值，联防原样继承，下一次进入休整期转换后恢复普通层数的显示。临时层数与普通层数分别传递，按盟约所属玩家读取。不能叠层的盟约继续隐藏数字。

顶栏、队友速查、干员详情和盟约弹窗都按第一档人数显示在场进度，例如维多利亚 7/3。未激活时按已上场人数点亮进度弧，零人时各段变灰，人数超过独行上限时回到中性圆盘。已激活时规程顶栏使用整圈并在上沿标明阶段，盟约各期使用按第一档人数分段的满环，省略阶段数字。弹窗标题的满环按第一档人数分段。简报的阵容不完整状态使用折角，禁用时内盘和外环一起灰显。

带专属底图和外环的主题保留其配色和层次，缺少对应素材时使用通用圆盘。盟约卡继续显示成员和预计叠层，库存按本人及同组共享卡池范围显示。

在「统计数据」的「对局记录」中可打开本机战斗回放。导入的独立回放在本机没有战绩时仍可再次打开。设置中的「自动保存战斗回放」只控制客户端本机录制的保存，服务器录制由管理端控制。详见历史记录 §37.501。

### 规程迁移补充（2026-11-09）

队友速查从成员栏右侧展开，按实际席位行定位并跟随名单垂直滚动；每行使用盟约、在场干员、策略三列，盟约仅显示图标与层数，禁用盟约不进入速查。盟约和干员单元格各自支持鼠标拖动、触屏横滑和键盘滚动，策略在同行固定；圆片打开对应玩家的盟约详情，干员打开其普通／精锐详情，策略打开姓名与效果卡。回合／阶段切换、战场身份或共享战场查看对象切换、外部操作及 Escape 收起。设置 → 战斗中的「悬停展开队友速查」默认关闭。开启后悬停 100 ms 展开，移开后收起。点击队友头像直接保持速查展开，并保留原观战按钮及双击快捷查看；切换战场优先收起，停留的指针不立即重新展开。触屏通过队友头像展开速查。展开使用 180 ms 向右揭开，收起使用 120 ms 回收；退出期间内容 inert，快速重开取消退出，减少动态效果模式改为 80 ms 淡入淡出。黑色单元格内边收窄，保持图标大小与二十席滚动对齐。保留本库公开在场名册，不增加数据通道或手牌数据。布局来自 MovCloud PR #922 `b3a9a994`；悬停、头像保持、动效与可用宽度为维护者要求的本库适配 [ASSUMED]。规程大厅每阶六个正式槽，策略后另页带入零至二名，不展示旧候补；原四版本仍在简报按既有候补规则带入零至二名。

### 横屏队友速查

四人对局中，触屏与鼠标使用相同的头像排布。头像之间保留 `.14rem` 的行距，触屏通过透明区域扩大点按范围。选中队友后，策略名称和「前往查看」按实际高度排版，速查三列与对应头像居中对齐。

速查展开时，右侧留出效果栏、卡池入口和商店操作按钮，下沿避开库存条、卡牌和左下角工具。WebGL 商店按可见按钮和卡槽的实际位置计算。高度不足时名单上移，仍放不下则可上下滚动。展开的队友行自动进入可视范围，之后可自由滚动查看其他席位。超过六席的名单沿用小头像和独立滚动，触屏保留 44 px 最小行高。

### 队友速查等级与头像动作

本库扩展 [#33](https://github.com/zhewang448/Stronghold-Protocol/issues/33)（2026-12-14）。上游对照为 `sganggs/Stronghold-Protocol` 的 `master@8c3c66960` 和 `dev@8772b8fc7`。
设置 → 战斗显示 →「紧凑队友头像」默认开启，旧设置没有此项时同样开启。参考[规程实机](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=300)，头像下沿显示目标生命值，自己用左侧白色三角标出。按 [#33 的客户端截图](https://github.com/zhewang448/Stronghold-Protocol/issues/33)，仅在收起时隐藏昵称。点击或悬停展开速查后，每个席位的昵称显示在头像右侧、状态上方。保留头像的查看提示、策略提示和速查。关闭后，昵称和生命值回到头像右侧。两套布局共用 `rowLp`，红色预扣额与联防剩余数沿用原有规则。

紧凑样式从本地 `ui/battle` 读取 `avatar_border` 和 `bg_hp`，无资源时使用 CSS 边框和暗色底。收起时状态图标背后保持透明，展开速查后由整行绘制底板。主题的 `own_team_row` 仅在旧版布局中直接绘制到 `.team__info`，避免战斗和结算时在图标后面留下黑条。上本显示等级和上箭头，精锐先显示三条橙色标记再展示干员头像，完美作战显示像素图和 PERFECT!。这些提示按录像用现有组件和 CSS 近似绘制 [ASSUMED]，减少动态效果时直接展示最终状态。

展开速查时，名单右侧显示每个可见存活席位的调度中心等级（本家等级），包括自己。主题提供 `shop_level_1` 至 `shop_level_6` 时使用该主题的玩家详情图标，否则显示罗马数字。无等级数据时留空。

本人和其他可见席位共用实时提示。观战席可看公开席位。每席保留最多两条待播动作 [ASSUMED]，结算扣血或淘汰会替换该席的过时提示。隐藏席位不播，淘汰后只允许本次淘汰提示。重连清空队列，快照不触发音效。关闭主题动效或系统启用减少动态效果时，保留静态提示。聊天、表情、完美连胜徽章与单次完美作战分别处理。

紧凑栏在战斗中显示省略号，先打完的席位立即换成对勾，参见 [PRTS 头像说明](https://prts.wiki/w/卫戍协议/帮助v2)。断连显示掉线图标，主动离开和淘汰沿用各自标志。预扣数字随战况变化，实际扣血按联防后结算显示 1.25 秒 [ASSUMED]。没有为率先完成、掉线、普通扣血另配声音。录像未能证明这些事件有独立头像音效。`POPDAMAGE_20/40/80` 也未证实与生命值扣减有关。

三套主题沿用各自的头像外框、速查等级图和行背景。默认终端、乌萨斯齐心团和可露希尔分别用深绿、棕金、靛蓝衬底 [ASSUMED]。速查展开时等级靠右下，姓名、状态和短暂动作分行。右界避开准备按钮、策略旁的效果栏及商店热区。

#### 上游覆盖清单（#33）

**头像音效与实机对照**。将[音效表](https://github.com/Kengxxiao/ArknightsGameData/blob/9aeb1e8b025ba6719a299dd915161b92a989af3e/zh_CN/gamedata/excel/audio_data.json#L19905-L19967)中的[音频样本](https://github.com/ArknightsAssets/ArknightsAssets2/tree/ae171877606eaae14aca2f918e5f60b95333a593/assets/dyn/audio/sound_beta_2/persistse/autochess)与实机录音做波形互相关，按 30 帧每秒的画面复核。下表记录客户端事件名。默认从素材清单播放原音，文件不可用时才合成。

| 头像动作 | 匹配的音效事件 | 丶明久《规程》P2 | 血狼实机 |
| --- | --- | --- | --- |
| 上本 | `ui.ON_AUTOCHESS_POPUPGRADE` | [05:00，四号和二号席先后升 II](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=300) | [02:55](https://www.bilibili.com/video/BV1hmWL6fEmQ/?t=174) |
| 晋升精锐 | `ui.ON_AUTOCHESS_POPUPGRADE` | [09:10，四号席](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=549)、[11:31，二号席](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=690) | [11:50](https://www.bilibili.com/video/BV1hmWL6fEmQ/?t=709) |
| 完美作战 | `ui.ON_AUTOCHESS_POPNOREDUCE` | [02:48 和 02:51，三号和一号席依次出现 PERFECT](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=168) | [03:23](https://www.bilibili.com/video/BV1hmWL6fEmQ/?t=202) |
| 淘汰 | `ui.ON_AUTOCHESS_POPGOFIRST` | [19:52，一、四号席淘汰](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=1192) | 未交叉确认 |

上本可见约 63 帧，完美作战约 66 帧。精锐在约 12 帧时由三张卡片转成头像。对应显示 2.10、2.20、2.15 秒，淘汰约 2.05 秒，缓动与光效为近似值 [ASSUMED]。音效表中三条原音的音高和音量倍率均为 1，延时为 0。P2 录音按 12 kHz 单声道、300 Hz 高通后与原音做波形投影，完美作战、上本和精锐的系数约 0.14，商店升级约 0.13，两席同时淘汰约 0.27。由此沿用商店音的 UI 增益，不单独放大淘汰声。录音只能比较相对音量。

核对上游时分别检查头像提示、本人操作和顶部公告。[本人上本约 05:04](https://www.bilibili.com/video/BV13LWM6BEvY/?p=2&t=304) 同时匹配头像提示和商店升级音（约 304.564 秒和 304.606 秒）。两路各随自己的事件触发，未将录像中的间隔写成固定延时。`TeamAction` 挂载时播放头像音，排队期间静音。`ticker.js` 的 `broadcast` 随文字公告出队播放。参见[音效替换入口](../ASSETS.md#头像提示音效)。

同步时先用 `git grep -nE 'shopLevel|GOLDEN_CHAR|SHOP_LEVEL|teamAction|winStreakLevel|team__fly' upstream/dev -- public/js public/css server/match shared` 定位新实现。上游目前将速查写在 `teamPanel.js` 内，本库另有 `teamFlyout.js`。按下表逐项采用等价的上游实现，并移除已被覆盖的本库入口。不要整文件覆盖本库的分组、触屏避让和观战逻辑。

| 功能 | 本库入口 | 上游覆盖时核对 |
| --- | --- | --- |
| 头像样式 | 检索 `compactTeamAvatars`、`team--compact`、`TeamPanel` 和 `TeamAction` | 先对照上游血量、自己标识、状态与头像动效。替换紧凑布局后保留旧版开关、个人选择和主机策略。若上游另有设置键，迁移显式关闭的旧值，核对四个语言包及设置搜索。 |
| 本家等级 | `public/js/ui/teamPanel.js` 的 `ShopLevel`、`teamFlyout.js` 的 `data-flyout-open`、`public/css/screens/game.css` 的 `.team__shop-level` | 点击与悬停展开、等级实时刷新、收起隐藏、主题和无素材回退。升级提示也使用等级组件。 |
| 上本 | `server/match/player/economy.js` 的 `SHOP_LEVEL`、`public/js/ui/teamActions.js` 的 `offTicker` | 保留原有文字播报，避免新旧监听器各播放一次。 |
| 精锐 | `server/match/player/acquire.js` 的 `_mergeChess` 和 `promote`、`server/match/match/messaging.js` 的 `tickerFor` | 合成与场上直接晋升都要核对。按公开替补身份取头像，不能把未公开的手牌直接晋升发给其他人。 |
| 完美作战 | `combat.js` 的 `_announceFieldPerfect`、`clientCombat.js` 的 `_fieldDone` 和 `bossRounds.js` 的 `_finishFinal` | 普通作战逐场触发，客户端回报和服务端演算都要检查。领袖战等全队胜负确定后按完美悬赏判定。 |
| 扣血与淘汰 | `server/match/match/settle.js` 中的 `loss` 和 `out` | 联防救回不扣血，等待救援期间不报淘汰。核对掉线、离开和淘汰标记。 |
| 头像音效 | `tools/assets/audio.mjs` 的 `UI_SFX`、`public/js/audio.js` 的 `warmTeamCues`、`teamCue`、`teamChime` | 先按[资源映射](../ASSETS.md#头像提示音效)核对上游事件和文件，重建清单，检查 common 分包。用 `test/audio-pools-data.test.js` 和 `test/ui/audio-pools.test.js` 核对共用键、三路上限、静音及回退。确认本人双音、逐席出队、重连和插件覆盖后再移除重复入口。 |

共用代码在 `public/js/ui/teamActions.js`、`teamPanel.js` 的 `useTeamActions` / `TeamAction` 和 `game.css` 的 `.team__action`。等精锐、完美作战、扣血与淘汰都改用上游消息后，再移除 `shared/protocol.js` 中的 `m.teamAction` 及其收发端。最后检查四套语言包、[网络契约](network.md#扩展版同盟的可选消息)和[迁移记录](../history/0.4.0.md#队友速查等级与头像动作)。移除清单前在上游和本库用相同数据、主题和视口对照。

- 服务端回归运行 `node --test test/match/standin-ownership.test.js test/match/playtest6-matchflow.test.js test/match/bosshit-ticker.test.js`。
- 设置 `CHROME_PATH` 与 `SP_E2E=1`，运行 `node --test --test-concurrency=1 test/ui/team-mobile-layout.e2e.test.js test/ui/regulation-migration.e2e.test.js`。重点检查四席手机横屏、二十席滚动、第四席查看按钮、商店和策略列，确认重连时不会重放旧提示。

## 界面主题与旧偏好迁移（2026-11-15）

设置 → 外观 → 界面主题统一使用上游 spTheme 1 框架，可选择内置终端、已安装的三种官方主题或导入的本机主题包。`settings.uiTheme` 保存选择；`themeVoice` 对局语音默认关闭，`themeMotion` 控制主题动画。旧 `terminalTheme/terminalVoice` 只作为一次性迁移输入，显式新值优先。服主首次默认与锁定仍通过客户端偏好策略生效，解锁恢复原个人选择。

主题只决定呈现。规程指令、自编、装备区与经典版规则继续由版本数据决定；官方主题可在五版使用。角色预览、大厅与资金卡共用加载和动画代码，遵守动态立绘、减少动画、离屏及后台暂停。被动主题语音让位于干员语音，试听使用同一声道，中日语音跟随个人语言选择。主题缺失使用默认呈现并保留选择，以便资源补装后恢复。

局外页面保持本库多人、训练、调配、个人数据和管理入口；大厅背景与音乐共用一个面板，统计与个人数据集中显示。三维简报预览与轻量策略小地图用途独立。来源、素材格式、兼容边界和本库验证见 [本轮迁移记录](../UPSTREAM-DEV-20261115.md) 与 [主题说明](../TERMINAL-THEMES.md)。

等待室按 `shared/playerCapacity.js` 的实际分组分页，4 席仍是一页，20 席为 A–E；每页保持真实席位编号与原立绘/取景操作。标出本组、已占席位和就绪人数，创建者计入就绪数，与底部开始条件一致。添加 AI 仍由服务器填最低空席，界面随后切到该席位所在页，不能把分页下标当成请求中的席位编号。切页动画按页内顺序，窄横屏限制立绘卡高度，让开始/准备操作可见。

### 适配问题修复（2026-11-15）

大厅右侧六个入口采用同一行高、图标宽度和相邻间距，个人工具保留语义分组。短横屏右栏内部滚动，不能覆盖底部模拟入口。设置弹窗同时保留 `settings-modal` 和 `setdlg`，标题图标参与正常布局、操作区可换行，宽度兼顾短屏与大字；设置内的薄荷色控件不继承规程大厅的红色季节变量。

策略列表同时遵守模式类型与 `inactiveModeIds`，与服务端实际可选名单一致；规程极速模拟不再展示被该模式排除的 30 个策略。“追随者们”只在其正式开放的模式显示，扩展随机策略使用独立入口。

规程商店职业标记以透明图片遮罩着色，不能把预制体的 Image 颜色画成图片背景；干员与道具名称遵守文字大小并保留 12px 下限，盟约文字保留 10px 下限。卡面和文字的可读性不依赖悬停；保留第一次点击预览、第二次确认购买及其放大反馈。界面主题 CSS 只加载一次并先于设备适配；触屏命中尺寸不能覆盖卡面的更大可读尺寸下限。策略后自选继续使用既有按阶分组的选择自编页。


### 本库官方主题 HUD 快速修复（2026-11-15）

预制顶栏两侧查看按钮使用 .72rem 高度并保留各主题图片比例，外框高度 .8rem；旧非预制顶栏不变，触屏命中范围仍由设备层保证。冻结、刷新及已冻结状态的悬停只改变背景颜色/亮度，保持背景图尺寸、位置与不平铺属性，不移动文字、费用或按钮盒。


官方主题的查看按钮在正常、悬停与选中态统一从 --chk-theme 读取主题图，无主题时回退原状态图；悬停仅提亮。冻结/刷新禁用底图优先选择当前主题的专用 frozen_bg_disable、refresh_bg_lock/refresh_bg_disable，共享 bg_lock 只作后备；可露希尔禁用刷新底图已含灰色图标，正常态黄色图标层不叠画。

### 上游开局演出与策略选择页（2026-11-15）

开局前沿用上游 `55f528e9fc4872388360ee85e13eca8594856204` 的房间入场与就绪反馈、协议难度场景亮起与连线流光、简报分区入场、策略卡展开和已选定策略确认。策略墙默认四列；点击头像后右侧展开详情，选定后显示确认页，已选策略框可只读查看。顶部显示决策状态、跳过和本局信息。动画不改变服务端阶段、倒计时和选择请求，`prefers-reduced-motion` 时保留信息与操作并关闭空间动画。

策略页保留本库分组卡池、各组独立时钟、跨组标识、随机策略、盟约预选和自定义立绘。小地图保留原来的左栏位置、11×4 地块裁切和尺寸，使用 `data/local-assets.json` 已列出的官方棋盘漫反射图集与战斗渲染器的 UV 区域绘制材质；红色入口和蓝色保护目标单独描边。它不创建 WebGL 上下文、不改变地图几何，素材缺失或加载失败回退原色块。[ASSUMED] 将三维棋盘表面映射为俯视缩略图的二维材质，不重现三维光照。

### 追加：版本配色、信息简报与独立模拟（2026-11-15）

房间根节点随 `roomVersion(room)` 输出 `data-season`，准备就绪、AI 和房主卡片共用 `is-lit` 状态，盟约四版本使用薄荷绿边框，规程使用红色边框；改版后立即刷新边框、名牌、夹片和就绪闪光。非规程开局简报照搬上游敌方/核心盟约/附加盟约/禁用干员纵向分区，规程沿用上游左右布局；自选调整和多人就绪计数仍可用。

独立模拟的协议选择使用上游官方难度场景图，规程使用赛季主视觉；难度说明、效果与回合信息、自适应卡片密度和等待室样式对齐上游。沿用本库开始操作、版本限制、房主权限和不限时开关。样式限定在协议选择与独立等待室范围，保留组队扩展控件。新增浏览器回归 `test/ui/upstream-layouts.e2e.test.js` 覆盖五版换色、房间内切版、桌面与横屏手机、独立开局、简报确认与本局信息回看。

### 规程极速模拟卡片补齐（2026-11-15）

修正 `LadderList` 的非等级模式分支：极速模拟使用上游完整 `pcard diff-card ladder__side` 结构，展示模式说明、编号、9 回合与战场信息，并带有发光层及选定印章。选中时复用上游 `proto-stamp` 动画，规程 1–20 级保留原选择回调、键盘操作与主机锁定条件。此前该分支误用等级数字按钮样式，仅显示一行名称，无法触发卡片的选定演出。

`test/ui/upstream-layouts.e2e.test.js` 新增规程专项回归：1920×1080/大字号、1440×900、844×390/特大字号和640×360，实际监听选定动画事件并检查正常播放时长，验证模式切换与极速模拟开局；减少动态效果时保留印章静态状态。与此前仅覆盖盟约四档难度的检查分开记录。


### 对局刷新与控制台登录开关（2026-11-15）

刷新或重连对局时，按版本恢复自选编队属于视图恢复；继续同步并显示锁定状态，但不弹出「修改将在下一局生效」。玩家实际编辑编队时仍提示一次，新一局沿用已保存的设置。

关闭控制台「启用登录界面」时，同时取消「允许非本机访问」，保存后立即生效。本机直接打开或从过期会话跳转到 `/login` 时，登录开关关闭便返回控制台首页并建立本机会话；非本机访问仍遵守原有校验。


### 首页入口与资源卡片排版（2026-11-15）

首页登录框、独立公告／更新行与版权页脚共同参与布局；桌面资源入口位于右下侧，不能覆盖登录框或公告。可用宽度不足时，资源入口移到公告下方，版权与仓库／版本信息随后换行。短窗口在首页内容区滚动，固定背景与右上角工具保持可用；规程片尾画面的顶部留白使用剩余空间，不再固定占据半屏。

素材与资源标题、资源状态和预载说明分行，中文标题保持完整，长状态文案允许换行；窄屏省略英文副标题并将个人数据操作纵向排列。间距、宽度断点和文字下限为用户确认的界面适配 [ASSUMED]，沿用原有翻译、资源操作与登录流程。

### 难度选择反馈（2026-11-15）

难度卡片与规程等级按钮选中时播放 360ms 扫光；等级按钮同时短促提亮 280ms。动效只影响按钮内的装饰层与亮度，不新增按钮位移。系统请求减少动态效果时保留最终选中配色，不播放新增动效。按用户要求仅执行一份定向浏览器脚本的基线、修改与回滚对照，不扩大测试范围。

### 难度选择页入场（2026-11-15）

按用户澄清补齐刚进入页面时的演出：保留已有卡片依次入场，规程等级区在极速卡片之后从右侧淡入（延迟 320ms，播放 400ms），开始按钮沿用后续入场。修正迁移样式中卡片入场的空动画声明；点击选择不重建等级区，前轮加入的扫光与提亮继续保留。减少动态效果时关闭等级区新增入场动画。仅做入场脚本的基线、修改与回滚定向对照。


## 手动观看赛季开场（2026-11-15）

按用户确认的预览，首页在登录框外的公告、更新内容信息行提供「观看开场」；大厅在当前版本名下一行居中提供同一入口。
保留首页 title-scroll、独立资源区和页脚的当前布局，小屏允许信息行换行，触屏入口至少 44px。
自定义大厅背景仍保留观看入口，不恢复被隐藏的徽标、标题等装饰。

仅点击才惰性加载并播放当前版本对应的原开场：规程使用 regulationFilm，盟约各期使用 allianceScene。
刷新、返回大厅、切换版本均不自动播放。每次点击可重新观看；准备素材期间也可跳过，Esc 与右上角「跳过」退出，
自然结束后回到原页面并恢复按钮焦点。进入房间、对局或版本变化时立即收起，并清理动画、计时器和音效。
缺素材时撤去播放层并提示通过「素材与资源」下载或导入后重试，不播放空白画面。
声音沿用上游节拍、音量、静音与自定义大厅音乐规则，静音音乐不额外预热，用户自己的音乐不被重启。

来源是已保存的上游 entryFilm、allianceScene 与 regulationFilm 实现，以及用户本轮明确选择的手动入口。
入口尺寸、短括号样式与减少动态效果下仍允许显式请求观看，是本库交互决定 [ASSUMED]；无自动触发，玩法与 golden 不变。
实现入口为 public/js/ui/entryFilmButton.js、public/js/ui/entryFilm.js 和 public/css/entry-film.css。

### 第 84 轮设置与名片

设置按界面、声音、战斗显示、操作、外观和资源分组，可搜索名称及说明。设置锁定沿用服主规则。名片选择涵盖各期官方名单，沿用独立皮肤、立绘和取景。规程按盟约阶段表显示阶段，圆盘沿用已验收主题素材。

### 局内外设置的显示范围

标题页、大厅和等待室共用局外设置。主页弹窗主题色、经典界面、上游与扩展更新提醒、素材存储与清理只在局外显示。左下角工具按钮、表情与标点栏、休整期覆盖热力图、心愿单、部署缩放与吸附、商店卡面标记与库存位置只在局内显示。画布商店的专属标记仍需所选主题支持。两边都能调整作战统计、伤害数字、战场状态条、自动保存回放、快捷键、画质与声音。

搜索只包含当前可用的设置。关闭心愿单时隐藏商店星标、刷新保护、命中提示和提示音的设置，关闭伤害数字时隐藏官方伤害数字，关闭作战统计时仅隐藏左下角工具组中对应的按钮选项。显隐按服主策略生效后的值判断，隐藏时保留个人偏好。快捷键在「操作」分类中只显示一组，遵守服主修改权限。

### 商店附属控件

附属按钮和紧凑标签沿用商店的布局单位与缩放（DOM 商店 `--reg-k`，画布商店 `--shop-stage-scale`）。收起或重排后按可见控件的实际边界定位。正文和滚动详情继续响应文字大小设置。

触屏按 `--tap-min` 向空闲处扩大点击范围。桌面与手机横屏都要检查两种商店在满槽、展开、收起和不同字号下的卡片、价格、升级、冻结与刷新按钮，避免挤压或拦截相邻操作。

### 横屏标点栏与商店

自动停靠的标点栏按商店完成缩放后的点击范围避让升级卡、价格徽标和画布商店的升级按钮。空间不足时只缩短可滚动的标点列表，给弹幕、表情设置和收起按钮留出空间。切换字号、字体加载完成或商店重新展开后重新测量。手动拖动的位置仍使用本机偏好。

### 商店心愿单

本局关注的干员和装备按对局和玩家区分，保存在当前标签页。点击「卡池与心愿单」里的卡片星标、本人盟约成员的星标、商店卡片上的星标，或使用详情按钮，都能添加及移除目标。点击星标不会购买或打开详情。卡池中的「★ 心愿单」合并列出干员和装备。

「卡池与心愿单」底部的「显示商店星标」与局内「设置 → 战斗显示 → 在商店显示心愿单星标」共用同一开关，默认开启。鼠标悬停或键盘聚焦商店卡片时显示空心星标，触屏直接显示，已关注的星标常显。卡片悬停上浮或选中放大时，星标跟随卡片。关闭该选项会移除普通商店和画布商店的星标按钮，保留金框、其他关注入口、提示和刷新保护。

商店星标的可见宽度约为卡宽的四分之一。普通商店用卡片同一套 rem 单位，画布商店按卡宽计算，两者随商店一起缩放。触屏单独按 `--tap-min` 扩大点击范围，向左上延伸，保留卡片中心的购买操作。与上方冻结、刷新按钮相遇时，优先响应这些按钮。

卡池与盟约面板的星标分别跟随卡池格子和成员头像的尺寸。窄屏下触控区向下扩展，横向为头像中心留出查看详情的位置。面板打开时，下方的商店星标不能盖住成员或截获点击。

商店卡片只用一颗 ★ 标记关注状态，命中时用金框高亮。短提示合并本次刷到的目标，干员的精锐进度只在短提示内显示。当前商店仍有目标时，点击刷新或按快捷键均须确认。已售出、已有精锐的干员及奖励选项不触发提醒。命中提示和刷新保护默认开启，提示音默认关闭。卡池面板和局内设置共用同一份偏好，保留已保存的选择并服从主机限制。关闭心愿单时入口恢复为「卡池总览」，本局星标保留。

### 本机战斗回放与试算

录像包的参战名单上限取自 `MAX_SEATS`，单场人数上限仍为 8。录制器按 `m.public.replayCuts` 排除回档撤销的战斗，保留同轮不同视角和多波联防。结算自动保存失败时同局提示一次。

本机回放库在首次升级时为旧录像逐条建立摘要。打开列表只读摘要，按 ID 播放时才读取正文。保存时在同一 IndexedDB 读写事务内计算配额、淘汰旧录像、更新正文和摘要，提交后再清理对应标记并通知同源标签页。详见[本机存储](../PRIVACY.md)和[作战试算](../TRAINING.md)。

### 规程新版大厅与主题（上游 v0.4.1）

规程的个人／联合模拟选项保存在浏览器内。极速模拟的难度页只列极速模拟，独立模拟页记住规程等级。同盟入口进入现有同盟方式和难度页，保留房间密钥、私密设置、公开房间、观战和主机限制。经典界面恢复旧的规程大厅与难度页，干员调配的现有明确偏好和主机锁定优先。

物资调配处的卡片可以按等阶或盟约筛选，预设、道具图鉴和列表仍可进入。规程的自选编队每阶有六个槽，选未勾选的持有干员的技能或模组会选中该干员。确认或退出时选择保存会一次提交本阶的更改。实际带入名单仍在策略后确认。

五个时期的大厅提供协议数据库和主题入口。主题页使用本机主题库和现有语音通道，服主锁定主题设置时，玩家仍可通过大厅入口查看预览。进规程简报时显示本组的准备卡，地图预览使用备战区域。队友速查的精锐头像显示橙色光晕，在场干员头像上方以白色短条显示普通装备，以黄色短条显示融合装备。

### 同盟聊天浮窗

等待室、简报、策略选择和结算从文字聊天入口查看记录。对局内打开交流时，有未读消息就显示记录，否则显示表情。两个页面都可以输入消息。查看记录才清除未读数。发送失败保留草稿，中文输入法选词期间的回车不会发送。补发的记录不重复弹出气泡。

顶部工具栏可切换内容、拖动、固定和关闭。固定后点棋盘或发送表情仍保留窗口。拖动手柄支持方向键移动、双击或 Home 复位。等待室按钮按玩家名字保存位置，局内窗口按可移动范围的比例保存位置。横屏手机默认避让头像、商店和角落按钮，键盘出现时按可见视口重新定位。

对局中两种模式共用原来的「交流」机器人按钮。缺少本地界面素材时使用表情矢量图标。有文字聊天时，表情冷却期间仍可打开浮窗阅读消息。表情分页保留本库的 12 页顺序、滑动翻页、滚轮翻页和上次发送的主题。文字聊天不可用时仍可使用单独的表情面板。
