const ADJECTIVES = [
  'Speedy', 'Fuzzy', 'Jolly', 'Sneaky', 'Bouncy', 'Cosmic', 'Turbo', 'Wobbly', 'Sparkly', 'Brave',
  'Giggly', 'Mighty', 'Sleepy', 'Zippy', 'Funky', 'Clever', 'Breezy', 'Dizzy', 'Lucky', 'Snappy',
];
const ANIMALS = [
  'Otter', 'Panda', 'Llama', 'Narwhal', 'Hedgehog', 'Penguin', 'Gecko', 'Koala', 'Walrus', 'Badger',
  'Platypus', 'Lemur', 'Ferret', 'Toucan', 'Axolotl', 'Moose', 'Wombat', 'Puffin', 'Yak', 'Capybara',
];

export function randomNickname(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const b = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
  return `${a} ${b}`;
}
