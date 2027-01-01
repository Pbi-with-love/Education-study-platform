// Skins, hairstyles and hair colours: one list for the page and for Blender (scripts/nx/cast.py reads the object below as JSON).
// sets: head = which version of the hair fits under the hat or hood; off = extras that give way, why = what the editor says about it; ways = colourways: name, swatch swaps, colour of the dot in the editor; hands = gloves.
// hairColor: name, sRGB value (dyed tips are mixed from it), brow swatch, group. hairNear: what to show until an extra hairstyle has loaded.
export const WARD = {
 "sets": {
  "AoDai": {"name": "Áo dài", "note": "Long tunic, silk trousers, khăn đóng", "head": "_Hat", "off": ["Beanie"], "ways": [["Indigo", {}, "3A4F8C"], ["School white", {"indigo": "silk"}, "F5EEE1"], ["Lotus pink", {"indigo": "lotus", "khan": "khan_rose"}, "E09AA4"]], "why": "The khăn đóng takes the place of a beanie."},
  "Academy": {"name": "Academy uniform", "note": "Blazer with crest, shirt and tie or bow", "cuts": [["Trousers and tie", "Academy"], ["Skirt and bow", "AcademySkirt"]], "ways": [["Navy", {}, "33456B"], ["Wine", {"blazer": "wine", "flannel": "sand", "tie": "blazer"}, "7C3543"], ["Forest", {"blazer": "forest", "flannel": "sand"}, "2C5240"]], "off": []},
  "Scholar": {"name": "Scholar", "note": "Long robe, shoulder cape, satchel with a scroll", "off": ["Backpack"], "ways": [["Teal", {}, "2F6470"], ["Plum", {"robe": "plum"}, "684669"], ["Ink blue", {"robe": "ink"}, "3F4C78"]], "why": "The satchel takes the place of a backpack."},
  "Astronaut": {"name": "Astronaut", "note": "Chunky suit, visor up, life-support pack", "head": "_Hood", "off": ["Beanie", "Headphones", "Backpack"], "hands": "suit_dk", "ways": [["Orange trim", {}, "F0ECE5"], ["Sky blue", {"suit": "sky_suit", "signal": "blazer"}, "9DBFD3"], ["Lilac", {"suit": "lilac", "signal": "plum"}, "B9A6CE"]], "why": "The helmet and life-support pack take the place of headphones, beanie and backpack."},
  "Cat": {"name": "Cat onesie", "note": "Hood with ears, paws and a tail", "head": "_Hood", "off": ["Beanie", "Headphones"], "ways": [["Ginger", {}, "E09A55"], ["Grey tabby", {"cat": "cat_grey"}, "A8A4A2"], ["Night", {"cat": "cat_night"}, "4B4753"]], "why": "The hood takes the place of headphones and beanie."},
  "Raincoat": {"name": "Raincoat", "note": "Hood down, toggles, rubber boots", "ways": [["Sunny yellow", {}, "EFB934"], ["Sea blue", {"rain": "rain_sea", "welly": "rain"}, "4B90AC"], ["Poppy red", {"rain": "rain_poppy", "welly": "forest"}, "D0523D"]], "off": []},
  "Gardener": {"name": "Gardener", "note": "Dungarees, rolled sleeves, gloves and a straw hat", "head": "_Hat", "off": ["Beanie", "Headphones"], "hands": "glove", "ways": [["Denim", {}, "4C6078"], ["Olive", {"denim": "olive", "shirt": "mustard"}, "6F7048"], ["Berry", {"denim": "berry", "wine": "forest"}, "8E3547"]], "why": "The straw hat takes the place of headphones and beanie."},
  "Winter": {"name": "Winter walk", "note": "Puffer jacket, knitted scarf, warm boots", "ways": [["Ice blue", {}, "8DB5CB"], ["Forest", {"puff": "forest", "signal": "mustard"}, "2C5240"], ["Berry", {"puff": "berry", "signal": "fleece"}, "8E3547"]], "off": []}
 },
 "hair": {"Tousled": "Tousled", "Curly": "Curly", "Bob": "Bob", "Bun": "Bun", "Long": "Long", "Crop": "Crop", "Ponytail": "Ponytail", "Braids": "Twin braids", "Afro": "Afro", "TwoBlock": "Two-block", "Wolf": "Wolf cut", "HalfBun": "Half-up bun"},
 "hairNear": {"Ponytail": "Bun", "Braids": "Long", "Afro": "Curly", "TwoBlock": "Crop", "Wolf": "Tousled", "HalfBun": "Long"},
 "hairColor": {
  "hair_black": ["Black", "3B2A24", "hair_black", "Natural"],
  "hair_brown": ["Brown", "5E3824", "hair_brown", "Natural"],
  "hair_chest": ["Chestnut", "87502F", "hair_chest", "Natural"],
  "hair_ginger": ["Ginger", "AE5B2C", "brow_ginger", "Natural"],
  "hair_blonde": ["Honey blonde", "CFA05A", "brow_blonde", "Natural"],
  "hair_grey": ["Ash grey", "8C8580", "hair_grey", "Natural"],
  "hair_cherry": ["Cherry red", "9C2F39", "brow_cherry", "Bold"],
  "hair_rose": ["Rose pink", "D98595", "brow_rose", "Bold"],
  "hair_violet": ["Violet", "75589C", "brow_violet", "Bold"],
  "hair_ocean": ["Ocean blue", "3A6A98", "brow_ocean", "Bold"],
  "hair_mint": ["Mint", "7DB89A", "brow_mint", "Bold"],
  "hair_snow": ["Snow white", "D2DEF4", "brow_snow", "Bold"]
 }
};
