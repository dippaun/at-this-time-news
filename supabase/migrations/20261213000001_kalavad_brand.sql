-- AT THIS TIME KALAVAD brand pass (applied to project ieuvqiuzqyqfiiayafqo on 2026-12-13 via SQL; recorded here).
-- Brand CTA handle + brand hashtag only. Headlines / summaries / article text about the town of Jasdan are real news and stay as written.
update public.posts set caption = replace(replace(caption, '@at_this_time_jasdan', '@at_this_time_kalavad'), '#Jasdan', '#Kalavad') where caption ~ '(@at_this_time_jasdan|#Jasdan)';
update public.posts set caption_parts = replace(replace(caption_parts::text, '@at_this_time_jasdan', '@at_this_time_kalavad'), '#Jasdan', '#Kalavad')::jsonb where caption_parts::text ~ '(@at_this_time_jasdan|#Jasdan)';
update public.posts set hashtags = replace(hashtags::text, '#Jasdan', '#Kalavad')::jsonb where hashtags::text like '%#Jasdan%';
update public.mandi_shares set caption = replace(caption, '@at_this_time_jasdan', '@at_this_time_kalavad') where caption like '%@at_this_time_jasdan%';
update public.app_settings set value = jsonb_set(value, '{handle}', '"@at_this_time_kalavad"') where key = 'brand' and value->>'handle' <> '@at_this_time_kalavad';
