/** 正文位于 iframe 的另一个文档里，那里的节点不是本页面 Element 的实例，只能按节点类型判断 */
export function isElement(node: Node): node is HTMLElement {
  return node.nodeType === Node.ELEMENT_NODE;
}

export function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

export function isLineBreak(node: Node): boolean {
  return node.nodeName === 'BR';
}

/** 占据位置但没有文字的元素，翻译时整体搬运 */
export function isAtomic(element: Element): boolean {
  return /^(?:IMG|HR|PICTURE)$/.test(element.tagName);
}

export function isBlankText(node: Node): boolean {
  return isText(node) && node.data.trim() === '';
}
