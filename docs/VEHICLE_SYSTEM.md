# Vehicles

Shuttles, cars, pickup trucks, carts, bicycles, and scooters on both campuses. Routes, stop names, and times are our own. They follow real roads and no real service.

## Parts

| File                         | What it does                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `shared/traffic/kinds.ts`    | Size, seats, speed on road, path, and grass, braking, and steering of each kind                  |
| `shared/traffic/lanes.ts`    | Turns a list of places into a smooth lane along real roads, with a speed for every bend          |
| `shared/traffic/fleet.ts`    | The plan for each campus: lanes, stops, traffic lights, stop signs, and where things park        |
| `shared/traffic/Traffic.ts`  | Drives everything that has no player at the wheel                                                |
| `shared/traffic/drive.ts`    | One step at the wheel, run by the server and predicted by the client                             |
| `scripts/assets/cars.py`     | Models the sedan, the SUV, and the pickup in Blender; `bus.py` the shuttle; `cars.ts` packs them |
| `src/game/world/cars.ts`     | Loads the cars, paints them, and makes the parked copies                                         |
| `src/game/world/vehicles.ts` | Cart, bicycle, and scooter, and the shuttle's doors and signs, built in code                     |
| `src/game/scene/boarding.ts` | The way from the kerb to a seat and back, as it is shown                                         |
| `src/game/scene/Vehicles.ts` | Wheels, doors, lamps, and lights on screen, and everything beside the road                       |

## Who decides

The server moves every vehicle and sends those within sight in the snapshot, 12 bytes each. A player asks with `board` and the vehicle's number. The server checks that the vehicle is close, slow, on the same campus, and has a free seat, and that a shuttle has its doors open. The first person in a car, cart, bicycle, or scooter drives. Everyone else is a passenger and their keys do nothing. Shuttles have no driver's seat to take.

The driver's client predicts with the same `stepDrive` as the server, so steering answers at once. A client cannot send a speed or a position. `tests/unit/rides.test.ts` tries to board from far away, twice, and in full vehicles.

## Doors, and getting in and out

The server puts somebody into their seat at once and opens that seat's door for 1.9 seconds. While a door is open the car's speed limit is zero, so nobody drives off with a passenger half inside. Three bits in the snapshot say that a door is open and which one.

What the screen shows is `boarding.ts`: people walk to the door, turn, and sit down, in the vehicle's own frame, so it also works on a shuttle that pulls away. There they go through the door and along the aisle. Somebody who walks off while getting out is not held back. None of this changes where the server says they are.

Indicators blink on one side only. Traffic signals before a turn, and a car with a player at the wheel signals the way the wheels are turned.

## Traffic

- Traffic keeps its distance, brakes for people and for whoever is driving a cart across the road, and stops at stop signs and red lights.
- Traffic lights are a function of the clock, so they need no messages.
- Two vehicles that wait for each other untangle after a few seconds. Somebody who stands in the road for half a minute is nudged aside. Nobody is ever hurt.
- While a player drives, the same look ahead limits their speed near people.
- A borrowed vehicle goes back to its place 75 seconds after it was left with nobody near.
- Stops open their doors for 11 seconds. Doors never close on somebody.

## On the map

The campus map shows stops, shuttles, and when the next one comes. Times are estimates from the distance left and the stops between, refreshed every five seconds.

## The cars

All cars and the shuttle are our own designs with no maker and no badge. Blender shapes the skin, cuts the windows and wheel openings, and lays lamps, grille, door lines, and handles on it. `npm run assets:cars` needs a Python with `bpy`; set `PYTHON` to point at it.

| Distance, for parked cars | Triangles with wheels |
| ------------------------- | --------------------- |
| Any that drives           | about 33,000          |
| Up to 9 m                 | about 27,000          |
| Up to 30 m                | about 7,300           |
| Further                   | the simple prop       |

Cars that drive have a cabin: seats, a dashboard, a wheel that turns, and tinted windows to look through both ways. Whoever drives in the traffic is seen at the wheel within 48 metres. They are invented people and only a picture: nobody can talk to them. `O` looks out from the driver's own eyes. On low graphics, and in parked cars, the windows are dark and the cabin is left out.

Paint has a clear coat that mirrors the sky. Each car, cart, and shuttle has a soft dark patch under it, so that it stands on the road also where the sun's shadow ends.

## Limits

- 255 vehicles for each campus, 26 in one snapshot.
- Players cannot take a vehicle to the other campus. The long-distance shuttle at The Commons still does that.
- Collisions between vehicles push apart; nothing dents.
- The dials do not move, and the mirrors show nothing. Bonnets and boots stay shut.
- The shuttle has 41,000 triangles, or 16,000 and no interior on low graphics.
- Cars that are part of the scenery in parking lots cannot be driven.
