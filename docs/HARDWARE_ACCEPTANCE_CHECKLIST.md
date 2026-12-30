# Hardware acceptance checklist

For a person at a real computer. The automated tests ran on machines with no graphics card, so nothing here can be ticked from their results.

Run `npm ci && npm run build && npm run server` and open http://localhost:8787, or open the staging site. Write down the computer, graphics card, operating system, browser versions, and display size. Do every row in Chrome and Safari, and in Firefox if you can.

| Check                   | What to do                                                                                             | Expected                                                                          | Chrome     | Safari     | Firefox    |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ---------- | ---------- | ---------- |
| Start                   | Create an account, make a character, enter a campus                                                    | The campus appears with no console errors                                         | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Movement and camera     | Walk, run, and jump around the Green. Push into walls and corners. Drag to look                        | No sticking, no walking through walls, the camera stays out of buildings          | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Frame rate              | Run `npm run performance low medium high ultra` and leave the computer alone until it prints its table | Goal: 60 on High with a good graphics card, 30 on Low without one                 | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Rain and night          | Stay for a full campus day (48 minutes)                                                                | Lamps light, the sky changes, and the frame rate holds                            | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Interiors               | Enter and leave eight buildings on each campus                                                         | No missing objects, no slowing down                                               | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Controller              | Plug in a controller, walk, look, jump, and open the map                                               | Every stick and button does what Settings says                                    | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Photo mode              | Open it, fly around, hide the interface, save a picture                                                | The picture is saved and the player has not moved                                 | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Sound                   | Listen outdoors, by the fountain, indoors, and in rain. Move every volume slider                       | Clear sound with no clicks                                                        | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Voice, two networks     | Two people on different home connections turn on voice, walk apart, then come back                     | Each hears the other fade with distance. The microphone light goes off with voice | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Voice through the relay | The same with one person on a phone hotspot and the relay configured                                   | Voice still connects                                                              | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Sleep and reconnect     | Close the laptop for a minute, then open it                                                            | The game reconnects by itself                                                     | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| An hour of play         | Play normally for an hour                                                                              | No slowdown, no errors, and steady memory                                         | UNVERIFIED | UNVERIFIED | UNVERIFIED |

Replace each UNVERIFIED with PASS or FAIL and a note.
