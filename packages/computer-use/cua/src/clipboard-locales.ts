/** Scope and consequence shown before the user grants clipboard access. */
export const clipboardPrompt = {
  question: {
    en: 'Allow the agent to read and replace your clipboard?',
    zh: '允许智能体读取和替换你的剪贴板吗？',
    ja: 'エージェントにクリップボードの読み取りと置き換えを許可しますか？',
    es: '¿Permitir que el agente lea y reemplace tu portapapeles?',
    fr: 'Autoriser l’agent à lire et remplacer votre presse-papiers ?',
    de: 'Darf der Agent Ihre Zwischenablage lesen und ersetzen?',
    ru: 'Разрешить агенту читать и заменять содержимое буфера обмена?',
    pt: 'Permitir que o agente leia e substitua sua área de transferência?',
  },
  detail: {
    en: 'Once allowed, the agent can send text that you copied in any application to the model, and can replace it. Content that a password manager marks as concealed stays hidden. This permission applies only to this session and expires when you close the session or restart DeepSeek Harness.',
    zh: '允许后，智能体可将你在任何应用中复制的文字发送给模型，也可替换剪贴板内容。密码管理器标记为隐藏的内容不会被读取。授权仅在当前会话内有效，关闭会话或重启 DeepSeek Harness 后自动失效。',
    ja: '許可すると、エージェントは任意のアプリでコピーしたテキストをモデルに送信し、置き換えることができます。パスワードマネージャーが非表示に指定した内容は読み取りません。この許可は現在のセッション中のみ有効で、セッションを閉じるか DeepSeek Harness を再起動すると失効します。',
    es: 'Si lo permites, el agente podrá enviar al modelo el texto que hayas copiado en cualquier aplicación y reemplazarlo. El contenido que un gestor de contraseñas marca como oculto no se lee. Este permiso solo es válido en esta sesión y caduca al cerrarla o reiniciar DeepSeek Harness.',
    fr: 'Une fois autorisé, l’agent peut envoyer au modèle le texte que vous avez copié dans n’importe quelle application, et le remplacer. Le contenu qu’un gestionnaire de mots de passe marque comme masqué n’est pas lu. Cette autorisation ne s’applique qu’à cette session et expire lorsque vous la fermez ou redémarrez DeepSeek Harness.',
    de: 'Nach der Freigabe kann der Agent Text, den Sie in einer beliebigen App kopiert haben, an das Modell senden und ersetzen. Inhalte, die ein Passwortmanager als verborgen markiert, werden nicht gelesen. Diese Erlaubnis gilt nur für diese Sitzung und endet beim Schließen der Sitzung oder Neustart von DeepSeek Harness.',
    ru: 'После разрешения агент сможет отправлять модели текст, скопированный в любом приложении, и заменять его. Содержимое, которое менеджер паролей пометил как скрытое, не читается. Разрешение действует только в этом сеансе и прекращается при его закрытии или перезапуске DeepSeek Harness.',
    pt: 'Depois de permitido, o agente poderá enviar ao modelo o texto que você copiou em qualquer aplicativo e substituí-lo. O conteúdo que um gerenciador de senhas marca como oculto não é lido. Esta permissão vale apenas para esta sessão e expira ao encerrá-la ou reiniciar o DeepSeek Harness.',
  },
}
