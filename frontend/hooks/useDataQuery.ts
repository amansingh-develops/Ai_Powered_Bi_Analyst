import { useQuery } from '@tanstack/react-query';
import { queryData } from '@/lib/db';

export function useDataQuery(queryKey: string[], sql: string) {
  return useQuery({
    queryKey,
    queryFn: async () => {
      try {
        const data = await queryData(sql);
        return data;
      } catch (error) {
        console.error('Data query failed:', error);
        throw error;
      }
    },
    // Cache the duckdb queries for 5 minutes
    staleTime: 5 * 60 * 1000, 
  });
}
