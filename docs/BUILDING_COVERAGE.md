# Building coverage

Written by `npm run geo:report`. Reviews by eye are recorded in `data/geo/reviews.json`. Do not edit by hand.

Statuses follow the project brief: Research pending, Geographic data verified, Exterior modeled, Exterior visually reviewed, Interior modeled, Interior accessible, Collision tested, Performance tested, Complete.

- **Collision tested** means `tests/unit/world.test.ts` walked from the front door to every room, seat, desk, and counter that can be used.
- **Complete** also needs somebody to have looked at the building from outside and inside.
- Outsides follow the real footprint and height. The Front column says where the design came from: a photograph, a published description, or only the building's type and campus. None is a survey.
- **Every interior is an approximation.** Floor counts are real where known. Rooms are invented to suit the building's purpose and never copy a floor plan. Private rooms in residences are not drawn: only lobbies, lounges, and corridors with locked doors.

## Kennesaw Campus

86 named buildings. All have verified geography and a modelled exterior; 85 exteriors have been reviewed by eye. 69 can be entered; 69 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Front | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- | --- |
| Austin Residence Complex 100 | Complete | 4 | 134 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 200 | Complete | 4 | 136 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 300 | Complete | 4 | 145 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 400 | Complete | 4 | 133 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 500 | Complete | 4 | 133 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 600 | Complete | 4 | 152 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 700 | Complete | 4 | 73 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 800 | Complete | 4 | 72 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 900 | Complete | 4 | 78 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1000 | Complete | 4 | 80 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1100 | Complete | 4 | 106 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1200 | Complete | 4 | 372 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1300 | Complete | 4 | 221 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1400 | Complete | 4 | 261 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex Town Hall | Complete | 2 | 23 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Auxillary Services & Programs | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Bagwell Education Building | Complete | 3 | 114 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Bailey Athletic Complex | Complete | 1 | 4 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Bailey Performance Center | Complete | 1 | 8 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Burruss Building | Complete | 4 | 139 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Campus Services | Complete | 1 | 19 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Carmichael Student Center | Complete | 3 | 183 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Catholic Center at KSU | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Center for Excellence in Teaching & Learning (CETL) | Complete | 2 | 37 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Central Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Clendenin Building | Complete | 3 | 42 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Convocation Center | Complete | 1 | 9 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Covered Walkway | Exterior modeled |  |  | By type and campus |  |  |
| Cox Family Enterprise Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Department of Event and Venue Management | Complete | 2 | 31 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Digital Learning Innovations | Complete | 2 | 33 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| East Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| English Building | Complete | 3 | 169 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hitting and Pitching Building | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Horace W. Sturgis Library | Complete | 3 | 85 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hospitality House | Complete | 2 | 23 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Joel A. Katz Music and Entertainment Business Program | Complete | 1 | 20 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Kennesaw Hall | Complete | 5 | 402 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 1 | Complete | 3 | 53 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 2 | Complete | 3 | 42 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 3 | Complete | 3 | 42 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 4 | Complete | 3 | 45 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 5 | Complete | 3 | 46 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 6 | Complete | 3 | 45 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 7 | Complete | 3 | 42 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 8 | Complete | 3 | 47 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 9 | Complete | 3 | 41 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 10 | Complete | 3 | 40 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 11 | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| KSU Place Apartments Club House | Complete | 1 | 4 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Legacy Gazebo | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Leo Delle and Lex Jolley Lodge | Complete | 2 | 24 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Mathematics & Statistics Building | Complete | 3 | 46 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Mickey Dunn Stadium Grandstand | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Morgan and Bailey Academic Learning Center | Complete | 5 | 209 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Music Building | Complete | 1 | 11 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| North Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Office of Alumni Affairs and Alumni Association | Complete | 2 | 39 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Onyx Theater | Complete | 1 | 4 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Pilcher Building | Complete | 2 | 27 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Prillaman Health Sciences | Complete | 5 | 408 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Public Safety Building | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| School of Conflict Management | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Science Building | Complete | 5 | 294 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Science Laboratory | Complete | 5 | 147 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Siegel Student Recreation & Activities Center | Complete | 1 | 56 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Social Sciences Building | Complete | 5 | 248 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Summit II | Complete | 1 | 73 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Technology Annex | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Technology Services | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| The Commons Dining Hall | Complete | 2 | 69 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| The Summit | Complete | 4 | 398 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Hall | Complete | 2 | 30 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village Deck Hall | Complete | 4 | 290 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village East | Complete | 5 | 637 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village Gate Hall | Complete | 4 | 120 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village North | Complete | 5 | 598 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village South | Complete | 5 | 621 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village Suites | Exterior visually reviewed |  |  | Read off photographs | Seen from the ground 2026-12-30 |  |
| University Village West | Complete | 5 | 726 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Visual Arts Building | Complete | 3 | 87 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Wellstar Student Health Services Clinic | Complete | 2 | 24 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| West Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Willingham Hall | Complete | 2 | 28 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Wilson Building | Complete | 1 | 5 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Zuckerman Museum of Art | Complete | 1 | 19 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |

## Marietta Campus

56 named buildings. All have verified geography and a modelled exterior; 56 exteriors have been reviewed by eye. 46 can be entered; 46 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Front | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- | --- |
| Academic Building | Complete | 3 | 119 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Administration Building | Complete | 1 | 43 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Architecture Building | Complete | 3 | 141 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Atrium Building | Complete | 3 | 174 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Baptist Union Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Civil and Environmental Engineering | Complete | 1 | 20 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Civil Engineering Soils Lab | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Commons 100 | Complete | 3 | 74 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 200 | Complete | 3 | 75 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 300 | Complete | 3 | 68 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 400 | Complete | 3 | 49 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 500 | Complete | 3 | 106 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 600 | Complete | 3 | 94 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Community Center | Complete | 1 | 5 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Courtyard 1000 | Complete | 4 | 386 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Courtyard 2000 | Complete | 4 | 263 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Courtyard 3000 | Complete | 4 | 269 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Crawford Lab Building | Complete | 2 | 47 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Design I Building | Complete | 2 | 46 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Design II Building | Complete | 3 | 92 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Design Link | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Engineering Hornet Hub | Complete | 3 | 66 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Engineering Technology Center | Complete | 4 | 194 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Event Center | Complete | 1 | 6 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Grounds Storage Building | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Heatherington Engineering Lab | Complete | 2 | 40 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hornet Village 1 | Complete | 4 | 244 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hornet Village 2 | Complete | 4 | 278 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Housing Center | Complete | 1 | 13 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Howell Residence Hall | Complete | 4 | 197 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Joe Mack Wilson Student Center | Complete | 2 | 113 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Lawrence V. Johnson Library | Complete | 3 | 95 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Library Rotunda | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Mathematics Building | Complete | 2 | 50 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Norton Residence Hall | Complete | 4 | 217 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| P60 Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Pump House | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Recreation and Wellness Center | Complete | 1 | 14 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Resident Community Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Robin and Doug Shore Innovation Center | Complete | 2 | 162 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Science Lab Annex | Complete | 2 | 15 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Stingers Dining Hall | Complete | 2 | 22 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Student Competition Team Building | Complete | 1 | 14 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 1 | Complete | 2 | 13 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 2 | Complete | 2 | 15 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 3 | Complete | 2 | 13 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 4 | Complete | 2 | 15 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 5 | Complete | 2 | 15 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 6 | Complete | 2 | 14 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 7 | Complete | 2 | 14 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 8 | Complete | 2 | 17 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 9 | Complete | 2 | 16 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 10 | Complete | 2 | 16 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns Activity Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| W. Claire Harris Textile Center | Complete | 2 | 68 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Wilder Communications Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |

## What the designed fronts are based on

Photographs were only looked at. None is copied into the game or its files. Anything not named here is our own guess.

| Building | Evidence | Based on |
| --- | --- | --- |
| Burruss Building | Read off photographs | Tan brick with cream bands, a top storey of glass, and a stepped tower with a lantern over the middle. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| Carmichael Student Center | Read off photographs | Low tan walls with cream bands, a gate of cream columns and grey steel arches, a round tower, a barrel roof. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| English Building | From published text | Brick with many windows. Clio walking tour |
| Horace W. Sturgis Library | Read off photographs | Plain tan brick with long strips of window and a glazed corner. Seen in one photograph believed to show it. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| Kennesaw Hall | Read off photographs | Round front of glass and grey metal under a thin white roof, tan-rose brick wings with small square windows. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| Morgan and Bailey Academic Learning Center | From published text | Five storeys of brick, glass, and metal panels under a plant room. Brasfield & Gorrie project page |
| Prillaman Health Sciences | Drawn for this building, front invented | Chosen by type |
| Siegel Student Recreation & Activities Center | Read off photographs | Tan brick piers with glass between them under a row of tilted roofs. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), seen from a distance |
| Social Sciences Building | Read off photographs | Red-brown brick on a tan base, rows of small square windows, a tall glazed stair with a thin roof that overhangs. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| The Commons Dining Hall | From published text | Stone, brick, stucco, and glass, with terraces on the upper floor. Choate project page |
| University Village Deck Hall | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| University Village East | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| University Village Gate Hall | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| University Village North | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| University Village South | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| University Village Suites | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| University Village West | Read off photographs | Dark brick below, cream walls above, deep cornice. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), one block of the group |
| Zuckerman Museum of Art | From published text | Black block below, white metal panels above, a glass corner at the entrance. Architect Magazine |
| Architecture Building | Drawn for this building, front invented | Exposed concrete frame, chosen by type |
| Atrium Building | Drawn for this building, front invented | Long brick wings either side of a tall glass hall, after its name |
| Design II Building | From published text | Brick laid as a patterned rain screen, set into a slope. Cooper Carry project page. Openings are ours |
| Engineering Hornet Hub | Drawn for this building, front invented | Chosen by type |
| Engineering Technology Center | Drawn for this building, front invented | Size and three storeys from Tradeline. The front is chosen by type |
| Joe Mack Wilson Student Center | Drawn for this building, front invented | Chosen by type |
| Lawrence V. Johnson Library | Drawn for this building, front invented | Curved wall drawn as glass bands to follow the footprint |
| Stingers Dining Hall | Drawn for this building, front invented | Round dining room drawn as glass to follow the footprint |

## Not in the game

KSU Center, the Sports and Entertainment Park with Fifth Third Stadium, Town Point, Chastain Pointe, and Paulding are separate sites outside the two campus maps.
