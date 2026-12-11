import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Toast from 'react-native-toast-message';
import { adminService, type IGaUser, type IPriceList } from '../services/adminService';
import { extractSapErrorMessage } from '@shared/utils';
import { useAuthStore } from '@core/auth/authStore';

export const useAdminUsers = () => {
  return useQuery<IGaUser[]>({
    queryKey: ['admin', 'users'],
    queryFn: adminService.getUsers,
    staleTime: 30_000,
  });
};

export const usePriceLists = () => {
  return useQuery<IPriceList[]>({
    queryKey: ['sap', 'price-lists'],
    queryFn: adminService.getPriceLists,
    staleTime: 5 * 60_000,
  });
};

export const useCreateUser = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      code,
      name,
      password,
      isAdmin,
      warehouseCode,
      priceList,
    }: {
      code: string;
      name: string;
      password: string;
      isAdmin: boolean;
      warehouseCode?: string;
      priceList?: number | null;
    }) => {
      const normalizedWhs = (warehouseCode ?? '').trim().toUpperCase();
      if (!isAdmin && !normalizedWhs) {
        throw new Error('Magasin obligatoire pour un non-admin.');
      }
      return adminService.createUser(
        code,
        name,
        password,
        isAdmin,
        normalizedWhs || undefined,
        priceList ?? null
      );
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      Toast.show({
        type: 'success',
        text1: 'Utilisateur créé',
        text2: `${vars.code} - ${vars.name}`,
      });
    },
    onError: (error: Error) => {
      Toast.show({
        type: 'error',
        text1: 'Erreur création',
        text2: extractSapErrorMessage(error),
      });
    },
  });
};

export const useToggleUserActive = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      code,
      currentActive,
    }: {
      code: string;
      currentActive: 'Y' | 'N';
    }) => adminService.toggleUserActive(code, currentActive),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error: Error) => {
      Toast.show({
        type: 'error',
        text1: 'Erreur mise à jour',
        text2: extractSapErrorMessage(error),
      });
    },
  });
};

export const useDeleteUser = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ code }: { code: string }) => adminService.deleteUser(code),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      Toast.show({
        type: 'success',
        text1: 'Utilisateur supprimé',
        text2: vars.code,
      });
    },
    onError: (error: Error) => {
      Toast.show({
        type: 'error',
        text1: 'Erreur suppression',
        text2: extractSapErrorMessage(error),
      });
    },
  });
};

export const useUpdateUserWarehouse = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      code,
      warehouseCode,
    }: {
      code: string;
      warehouseCode?: string;
    }) => adminService.updateUserWarehouse(code, warehouseCode),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      Toast.show({
        type: 'success',
        text1: 'Magasin mis à jour',
        text2: vars.warehouseCode ? `${vars.code} -> ${vars.warehouseCode}` : `${vars.code} sans magasin`,
      });
    },
    onError: (error: Error) => {
      Toast.show({
        type: 'error',
        text1: 'Erreur mise à jour magasin',
        text2: extractSapErrorMessage(error),
      });
    },
  });
};

export const useUpdateUserPriceList = () => {
  const queryClient = useQueryClient();
  const currentUserCode = useAuthStore((s) => s.user?.userCode);
  const updateCurrentUserPriceList = useAuthStore((s) => s.updateCurrentUserPriceList);

  return useMutation({
    mutationFn: ({
      code,
      priceList,
    }: {
      code: string;
      priceList: number | null;
    }) => adminService.updateUserPriceList(code, priceList),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      if (currentUserCode && currentUserCode.toLowerCase() === vars.code.toLowerCase()) {
        updateCurrentUserPriceList(vars.priceList ?? undefined);
      }
      Toast.show({
        type: 'success',
        text1: 'Liste de prix mise à jour',
        text2: vars.priceList
          ? `${vars.code} -> Liste n°${vars.priceList}`
          : `${vars.code} -> Liste par défaut (19)`,
      });
    },
    onError: (error: Error) => {
      Toast.show({
        type: 'error',
        text1: 'Erreur mise à jour liste de prix',
        text2: extractSapErrorMessage(error),
      });
    },
  });
};

export const useResetPassword = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      code,
      newPassword,
    }: {
      code: string;
      newPassword: string;
    }) => adminService.resetPassword(code, newPassword),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      Toast.show({
        type: 'success',
        text1: 'Mot de passe réinitialisé',
        text2: `Compte ${vars.code}`,
      });
    },
    onError: (error: Error) => {
      Toast.show({
        type: 'error',
        text1: 'Erreur réinitialisation',
        text2: extractSapErrorMessage(error),
      });
    },
  });
};
