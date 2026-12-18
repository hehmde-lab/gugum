const labels = new Map([
  ['person', 'Людина'],
  ['bird', 'Птах'],
  ['cat', 'Кіт'],
  ['dog', 'Собака'],
  ['horse', 'Кінь'],
  ['sheep', 'Вівця'],
  ['cow', 'Корова'],
  ['elephant', 'Слон'],
  ['bear', 'Ведмідь'],
  ['zebra', 'Зебра'],
  ['giraffe', 'Жирафа'],
]);
export function categoryLabel(category: string) {
  return labels.get(category) ?? 'Тварина';
}
