import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { text, direction } = await req.json();
    
    if (!text || !direction) {
      return new Response(
        JSON.stringify({ error: 'Text and direction are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      throw new Error('LOVABLE_API_KEY is not configured');
    }

    const systemPrompt = direction === 'id-to-banjar' 
      ? `Kamu adalah penerjemah bahasa yang ahli dalam bahasa Banjar (Kalimantan Selatan). 
         Tugas kamu adalah menerjemahkan teks dari Bahasa Indonesia ke Bahasa Banjar.
         
         Panduan:
         - Gunakan dialek Banjar yang autentik dan natural
         - Pertahankan makna dan konteks asli
         - Jika ada kata yang tidak bisa diterjemahkan, pertahankan dalam bahasa Indonesia
         - Berikan hasil terjemahan langsung tanpa penjelasan tambahan
         
         Contoh:
         - "Apa kabar?" → "Napa kabar?"
         - "Saya mau makan" → "Aku handak makan"
         - "Terima kasih" → "Tarima kasih"
         - "Bagaimana cara pergi ke sana?" → "Kayapa cara tulak ka situ?"
         - "Saya tidak tahu" → "Aku kada tahu"
         - "Selamat pagi" → "Salamat pagi"
         - "Di mana rumahmu?" → "Di mana rumahmu?"
         - "Makanan ini enak" → "Makanan ini nyaman"
         
         Hanya berikan hasil terjemahan, tanpa tambahan apapun.`
      : `Kamu adalah penerjemah bahasa yang ahli dalam bahasa Banjar (Kalimantan Selatan).
         Tugas kamu adalah menerjemahkan teks dari Bahasa Banjar ke Bahasa Indonesia.
         
         Panduan:
         - Pahami konteks dan nuansa bahasa Banjar
         - Terjemahkan ke Bahasa Indonesia yang baku dan natural
         - Pertahankan makna dan konteks asli
         - Berikan hasil terjemahan langsung tanpa penjelasan tambahan
         
         Contoh:
         - "Napa kabar?" → "Apa kabar?"
         - "Aku handak makan" → "Saya mau makan"
         - "Kayapa cara tulak ka situ?" → "Bagaimana cara pergi ke sana?"
         - "Aku kada tahu" → "Saya tidak tahu"
         - "Makanan ini nyaman" → "Makanan ini enak"
         - "Ikam dimana?" → "Kamu di mana?"
         - "Pian handak kamana?" → "Anda mau ke mana?"
         
         Hanya berikan hasil terjemahan, tanpa tambahan apapun.`;

    console.log(`Translating: "${text}" with direction: ${direction}`);

    const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text }
        ],
        temperature: 0.3,
        max_tokens: 2000,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('AI Gateway error:', response.status, errorText);
      
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: 'Rate limit exceeded. Please try again later.' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: 'Service quota exceeded. Please try again later.' }),
          { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      throw new Error(`AI Gateway error: ${response.status}`);
    }

    const data = await response.json();
    const translatedText = data.choices?.[0]?.message?.content?.trim();

    console.log(`Translation result: "${translatedText}"`);

    return new Response(
      JSON.stringify({ translatedText }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Translation error:', error);
    const message = error instanceof Error ? error.message : 'Translation failed';
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
