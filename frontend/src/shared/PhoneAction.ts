import { createContext, type ComponentType } from 'react';

export type PhoneActionProps = { collectionId: number; onRefresh: () => void };
export const PhoneAction = createContext<{
  Action: ComponentType<PhoneActionProps>;
  switchApp: () => void;
} | null>(null);
