// ─── Service Articles SAP B1 ─────────────────────────────────────────────────
import { apiClient } from '@core/api/client';
import { ENDPOINTS } from '@core/api/endpoints';
import type { IArticle, IBarCode, IWarehouseStock, IItemGroup } from '@shared/types';
import type { ISapResponse } from '@shared/types';

// Liste de prix de vente SAP par défaut pour les étiquettes de rayon (PRIX T0 = 19 sur Global Action)
export const DEFAULT_SALES_PRICE_LIST = 19;
const FALLBACK_SALES_PRICE_LISTS = [19, 20, 12, 14] as const;
const PURCHASE_PRICE_LISTS = new Set([1, 11, 13]);

export interface ISapPriceList {
  PriceListNo: number;
  PriceListName: string;
}

const SUPPRESSION_FIELD_CANDIDATES = [
  'U_EnCoursSuppression',
  'U_EnCoursSupression',
  'U_EncoursSuppression',
  'U_EncoursSupression',
  'U_En_Cours_Suppression',
  'U_En_Cours_Supression',
  'U_DeleteInProgress',
] as const;

const isTruthyFlag = (value: unknown): boolean => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toUpperCase();
  return ['Y', 'YES', 'OUI', 'TRUE', '1', 'TYES', 'T'].includes(normalized);
};

const isPendingDeletion = (article: Record<string, unknown>): boolean => {
  for (const key of SUPPRESSION_FIELD_CANDIDATES) {
    if (isTruthyFlag(article[key])) return true;
  }

  for (const [key, value] of Object.entries(article)) {
    const k = key.toLowerCase();
    if (
      (k.includes('suppression') || k.includes('supression') || k.includes('delete')) &&
      isTruthyFlag(value)
    ) {
      return true;
    }
  }

  return false;
};

const isVisibleForTransactions = (article: IArticle): boolean => {
  const raw = article as unknown as Record<string, unknown>;
  if (String(raw.Frozen ?? '').toUpperCase() === 'TYES') return false;
  if (isPendingDeletion(raw)) return false;
  return true;
};

/** Résout le prix de vente à afficher sur les étiquettes selon la liste attribuée à l'utilisateur */
const resolveSalesPrice = (
  itemPrices: Array<{ PriceList: number; Price: number | null }> | undefined,
  preferredPriceList?: number | null
): number => {
  if (!itemPrices || itemPrices.length === 0) return 0;

  // 1. Si l'utilisateur a une liste de prix attribuée, on utilise prioritairement celle-ci
  if (preferredPriceList != null && preferredPriceList > 0) {
    const preferred = itemPrices.find((p) => p.PriceList === preferredPriceList);
    if (preferred && (preferred.Price ?? 0) > 0) {
      return preferred.Price!;
    }
  }

  // 2. Fallback sur les listes de vente Global Action (19 = PRIX T0, 20 = PRIX T1, 12, 14)
  for (const listNo of FALLBACK_SALES_PRICE_LISTS) {
    const match = itemPrices.find((p) => p.PriceList === listNo);
    if (match && (match.Price ?? 0) > 0) {
      return match.Price!;
    }
  }

  // 3. Dernier recours : première liste de vente positive (hors listes d'achat 1, 11, 13)
  const anySales = itemPrices.find(
    (p) => !PURCHASE_PRICE_LISTS.has(p.PriceList) && (p.Price ?? 0) > 0
  );
  return anySales?.Price ?? 0;
};

/** Récupère un article par son ItemCode (avec stock par entrepôt + prix vente) */
const getByCode = async (
  code: string,
  preferredPriceList?: number | null
): Promise<IArticle> => {
  // Champ réel SAP = "PriceList" (pas "PriceListNum") — vérifié Postman 2026-03-18
  type IItemRaw = IArticle & {
    ItemPrices?: Array<{
      PriceList: number;
      Price: number | null; // null si liste non configurée côté SAP
    }>;
  };
  const { data } = await apiClient.get<IItemRaw>(ENDPOINTS.ITEM_BY_CODE_WITH_STOCK(code));
  const price = resolveSalesPrice(data.ItemPrices, preferredPriceList);
  return { ...data, price };
};

/** Récupère les listes de prix configurées dans SAP */
const getPriceLists = async (): Promise<ISapPriceList[]> => {
  const { data } = await apiClient.get<ISapResponse<ISapPriceList>>(ENDPOINTS.PRICE_LISTS);
  return (data.value ?? []).sort((a, b) => a.PriceListNo - b.PriceListNo);
};

/** Recherche d'articles par nom (startswith, max 15 résultats) */
const searchByName = async (term: string): Promise<IArticle[]> => {
  const { data } = await apiClient.get<ISapResponse<IArticle>>(ENDPOINTS.ITEMS_SEARCH(term));
  return data.value.filter(isVisibleForTransactions);
};

/** Recherche d'articles par code article (startswith, max 15 résultats) */
const searchByCode = async (term: string): Promise<IArticle[]> => {
  const { data } = await apiClient.get<ISapResponse<IArticle>>(ENDPOINTS.ITEMS_SEARCH_BY_CODE(term));
  return data.value.filter(isVisibleForTransactions);
};

/**
 * Recherche par code-barres — double stratégie :
 * 1. Filtre sur Items.BarCode (champ simple)
 * 2. Si vide → cherche dans l'entité BarCodes → récupère ItemNo → getByCode
 */
const searchByBarcode = async (barcode: string): Promise<IArticle | null> => {
  // Stratégie 1 : champ BarCode sur Items
  const { data: itemsResult } = await apiClient.get<ISapResponse<IArticle>>(
    ENDPOINTS.ITEMS_BY_BARCODE(barcode)
  );

  if (itemsResult.value.length > 0) {
    return itemsResult.value.find(isVisibleForTransactions) ?? null;
  }

  // Stratégie 2 : entité BarCodes séparée
  try {
    const { data: barcodeResult } = await apiClient.get<ISapResponse<IBarCode>>(
      ENDPOINTS.BARCODE_BY_VALUE(barcode)
    );

    if (barcodeResult.value.length > 0) {
      const article = await getByCode(barcodeResult.value[0].ItemNo);
      return isVisibleForTransactions(article) ? article : null;
    }
  } catch {
    // BarCodes entity peut ne pas exister — on ignore
    if (__DEV__) console.log('[itemService] BarCodes entity fallback failed');
  }

  return null;
};

/**
 * Récupère le stock par entrepôt pour un article
 * Filtre uniquement les entrepôts avec du mouvement
 */
const getStockByWarehouse = async (code: string): Promise<IWarehouseStock[]> => {
  const article = await getByCode(code);

  if (!article.ItemWarehouseInfoCollection) {
    return [];
  }

  return article.ItemWarehouseInfoCollection
    .filter((wh) => wh.InStock > 0 || wh.Committed > 0 || wh.Ordered > 0)
    .map(({ WarehouseCode, InStock, Committed, Ordered }) => ({
      WarehouseCode,
      InStock,
      Committed,
      Ordered,
    }));
};

/**
 * Récupère toutes les familles d'articles (ItemGroups)
 * Gère la pagination SAP (odata.nextLink) pour charger toutes les pages
 */
const getItemGroups = async (): Promise<IItemGroup[]> => {
  type IGroupPage = ISapResponse<IItemGroup> & { 'odata.nextLink'?: string };
  const allGroups: IItemGroup[] = [];

  // Première page
  const firstPage = await apiClient.get<IGroupPage>(ENDPOINTS.ITEM_GROUPS);
  allGroups.push(...firstPage.data.value.map((g) => ({ Number: g.Number, GroupName: g.GroupName })));

  // Pages suivantes via odata.nextLink
  let nextLink: string | undefined = firstPage.data['odata.nextLink'];
  while (nextLink) {
    const nextPage = await apiClient.get<IGroupPage>(nextLink);
    allGroups.push(...nextPage.data.value.map((g) => ({ Number: g.Number, GroupName: g.GroupName })));
    nextLink = nextPage.data['odata.nextLink'];
  }

  return allGroups;
};

export const itemService = {
  getByCode,
  getPriceLists,
  searchByName,
  searchByCode,
  searchByBarcode,
  getStockByWarehouse,
  getItemGroups,
};
