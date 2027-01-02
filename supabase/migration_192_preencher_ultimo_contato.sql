-- Preenche leads.ultimo_contato_em dos leads antigos com a data da primeira interação do negócio (deals.first_interaction_at).
-- Só onde ainda está vazio (nunca sobrescreve uma data gravada por clique no WhatsApp). Se o lead tiver mais de um negócio, vale a mais antiga.
update public.leads l
   set ultimo_contato_em = x.primeira
  from (select lead_id, min(first_interaction_at) as primeira
          from public.deals
         where lead_id is not null and first_interaction_at is not null
         group by lead_id) x
 where l.id = x.lead_id and l.ultimo_contato_em is null;
