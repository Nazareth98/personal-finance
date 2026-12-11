import { createContext, useContext } from 'react';
import { LogoAvatar } from '@personal-finance/ui';
import type { AccountInstitution } from '../ledger/contracts';

/** Ícones de instituição servidos pelo Pluggy por id de conector (o mesmo usado no Pluggy Connect). */
export const institutionLogoUrl = (connectorId: number) => `https://cdn.pluggy.ai/assets/connector-icons/${connectorId}.svg`;

/** V3-028: o banco de cada conta para o app inteiro; nenhuma tela precisa lembrar de repassar a lista. */
export const InstitutionsContext = createContext<readonly AccountInstitution[] | undefined>(undefined);

/** Logo do banco da conta (D-052, V3-024); conta manual ou sem banco reconhecido mostra o monograma do nome. */
export function InstitutionLogo({ accountId, accountName, institutions, size = 'md' }: {
  accountId: string; accountName: string; institutions?: readonly AccountInstitution[]; size?: 'sm' | 'md' | 'lg';
}) {
  const shared = useContext(InstitutionsContext);
  const institution = (institutions ?? shared)?.find(item => item.accountId === accountId) ?? shared?.find(item => item.accountId === accountId);
  return <LogoAvatar name={institution?.name ?? accountName} size={size}
    {...(institution?.logoUrl ? { src: institution.logoUrl } : institution?.connectorId ? { src: institutionLogoUrl(institution.connectorId) } : {})} />;
}
