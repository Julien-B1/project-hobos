# Battle map archetypes

Draft for owner review ahead of v0.4.0. Implementation requires separate approval.

Design each map for one encounter. Use the existing 40 × 40 river map as a scale reference. At the normal camera zoom, a player should be able to identify the setting, spot a destination and anticipate the route to it. The seed can change the layout while preserving what makes that encounter distinctive.

## Proposed first five

| Archetype | Encounter layout                                                                                                                  | Generation proposal                                                                                                                                                                                                                                                                                                                                        | First visual and movement check                                                                                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Plain     | Open grassland with room to approach from almost any direction. A low rise gives the eye a landmark.                              | Start with continuous grass, broad shallow undulations and a few patches of exposed earth. Keep the centre open. Keep the existing flat test map as a geometry fixture.                                                                                                                                                                                    | Click across the field. The character should take a near-direct route, and the slight rise should remain visible at encounter zoom.                                                                                            |
| Forest    | Two clearings joined by a short woodland trail and a longer way around a stand of trees.                                          | Lay out clearings and passages first. Grow clusters of existing tree species around them. Vary density along the edges so clearings have irregular outlines.                                                                                                                                                                                               | Walk from one clearing to the other. Rotate the camera at the fork and check that the canopy lets the player see and select both exits.                                                                                        |
| Desert    | A broad sandy basin between offset dune ridges. One route follows the trough and another climbs a shoulder with a view across it. | Give the dunes a shared wind direction, vary their length and leave gaps between ridges. Use exposed rock sparingly as a landmark. Use the existing sand, rock and slope shapes for the first pass.                                                                                                                                                        | From the basin, pick out a climbable shoulder by its silhouette, then walk over it. Check the same view under low sun so the shaded side of a dune stays legible.                                                              |
| Dungeon   | A roofless suite of rectangular rooms with straight walls. A junction offers two ways into the main room.                         | Place rooms on the grid and connect them with right-angled corridors and open doorways. Start with dressed-stone walls. Vary floor textures by room or corridor, for example broad flagstones and small worn tiles. Vary wall textures independently, for example coursed blocks and rough masonry. Keep corners square and align courses along each wall. | At full cut height, see into the rooms from above. Follow both routes through the doorways. At play zoom, identify a room and a corridor by floor treatment and distinguish two wall treatments without relying on tint alone. |
| Cavern    | A roofless rock hollow with irregular chambers, narrow throats and a fork around a surviving rock mass.                           | Shape connected pockets of open floor, carve curved links, then build faceted rock around their edges. Vary chamber width and rim height. Keep the passages open to the sky all the way through.                                                                                                                                                           | Follow the fork and rejoin the main chamber. Inspect the narrowest bend from opposite camera angles for a rock face that visually closes a walkable opening.                                                                   |

For the dungeon, the first art decision is a single room and adjoining corridor viewed at game scale. Agree on floor and wall texture scale there before applying the palette to a generated layout. For the cavern, judge the outline of the floor first. The silhouette of the chambers should make the setting recognisable even in a single rock material.

## Settlements for a later milestone

| Archetype | Encounter to keep in mind                                                                                          | Decision that depends on building design                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Village   | A lane widens around a common, with loosely spaced cottages and a second route through gardens behind them.        | Cottage footprints, entrances and spacing establish the width of the lane and whether the garden route fits.            |
| Urban     | A short street connects a junction to a small square. A narrow alley around a dense block gives a second approach. | Building frontage, party walls, corner entrances and roof visibility determine which passages can be seen and selected. |

Return to these layouts once the project has representative building footprints and a decision on how buildings appear under the cut. Until then they are design sketches only.

## Other candidates for discussion

- **Mountain pass.** A switchback gains height between two rock shelves. The interesting choice is visible in profile as well as from above. This would be my first addition because it makes direct use of multi-level navigation.
- **Marsh.** Shallow channels divide patches of dry ground. The player can wade across a short stretch or follow a longer dry ridge. The first question is whether water depth can be read reliably from the camera.

## Proposed delivery order after approval

1. **Plain.** Establish a seeded, encounter-sized outdoor map through the existing catalog and map picker. Compare it with the river map at the same zoom to judge relief and scale.
2. **Forest, then desert.** Review how a character moves through vegetation first, then how exposed relief changes route choice. Reuse terrain, tree and material routines where their behaviour fits each map.
3. **Dungeon, then cavern.** Review the dungeon material sample, then a connected room layout. Use the same camera framing to judge the cavern's organic passages against the dungeon's straight ones.

For each archetype, keep a reference seed and at least two contrasting seeds. Check reproducibility for the same size and seed, a valid starting surface and a route to each intended encounter area using the existing navigation rules. Inspect the smallest supported layout so a short ridge, corridor or stand of trees cannot seal off the map. Capture a common overview and one character-scale view. Check picking and the cut at the most ambiguous feature, such as a doorway with a wall in front of it.

## Decisions for the review

1. Does the first milestone cover all five playable archetypes, or should the three outdoor maps form the first delivery?
2. Do we want a woodland trail with visible forks, as proposed, or a denser forest where finding the clearing is part of the encounter?
3. Which dungeon references best express the desired floor and wall finishes at the game's camera distance?

Project references include the [river scale and generation pipeline](wiki/River-Map.md), [map and material extension guide](wiki/Extending.md) and [milestone roadmap](wiki/Home.md).
