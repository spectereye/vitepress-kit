import MeshProbe from '../common/MeshProbe.vue'
import DeckControls from './DeckControls.vue'
import DefaultTheme from 'vitepress/theme'
import { install } from 'element-plus'
import 'element-plus/dist/index.css'
import './tailwind.css'
import './custom.css'
import './paged.css'
import './presentation.css'
import { allStore } from '@site-store'
import MathInput from '../common/MathInput.vue'
import PrintButton from '../common/PrintButton.vue'
import PresentButton from '../common/PresentButton.vue'
import ContentToggle from '../common/ContentToggle.vue'
import DynamicTOC from '../common/DynamicTOC.vue'
import Comment from '../common/Comment.vue'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('MeshProbe', MeshProbe)
    app.component('DeckControls', DeckControls)
    // install element-plus
    install(app)
    // register your custom global components
    app.component('Inp', MathInput)
    app.component('PrintButton', PrintButton)
    app.component('PresentButton', PresentButton)
    app.component('ContentToggle', ContentToggle)
    app.component('DynamicTOC', DynamicTOC)
    app.component('Comment', Comment)
    // make store globally available
    app.config.globalProperties.$g = allStore

    if (typeof window !== 'undefined') {
      const slide = Number(new URLSearchParams(location.search).get('slide'))
      if (window !== window.top && Number.isSafeInteger(slide) && slide > 0) {
        document.documentElement.dataset.presentation = slide
        const style = document.createElement('style')
        style.textContent = 'html[data-presentation] .vp-doc .article-slide[data-slide="' + slide + '"] { display: block !important; }'
        document.head.append(style)
      }
      window.addEventListener('beforeprint', () => {
        if (typeof window !== 'undefined') {
          const printPageTitle = document.title
          const printPageDate = new Date().toISOString().split('T')[0]
          const printPageDomain = window.location.hostname
          document.documentElement.style.setProperty('--print-page-title', `'${printPageTitle}'`)
          document.documentElement.style.setProperty('--print-page-date', `'${printPageDate}'`)
          document.documentElement.style.setProperty('--print-page-domain', `'${printPageDomain}'`)
        }
      })
    }
  },
}
